# Architecture Documentation — Giải thích Kiến trúc

## 1. Tổng quan Kiến trúc

Task Manager sử dụng kiến trúc **serverless hoàn toàn** trên AWS, gồm 4 tầng chính:

```
┌───────────────────────────────────────────────────────────────────┐
│  EDGE LAYER                                                       │
│  CloudFront CDN ──(OAC)──▶ S3 Private Bucket                    │
│  + Cognito User Pool (JWT Authentication)                         │
├───────────────────────────────────────────────────────────────────┤
│  API LAYER                                                        │
│  API Gateway (REST) ──(Cognito Authorizer)──▶ Lambda Functions   │
│  Throttle: 100 req/s, Burst: 50                                  │
│  CORS: CloudFront domain only                                     │
├───────────────────────────────────────────────────────────────────┤
│  COMPUTE LAYER (inside Custom VPC)                                │
│  4 Lambda Functions trong 2 Private Subnets (multi-AZ)           │
│  Security Group: outbound 443 → DynamoDB Prefix List only         │
├───────────────────────────────────────────────────────────────────┤
│  DATA LAYER                                                       │
│  VPC Gateway Endpoint ──(AWS Private Backbone)──▶ DynamoDB       │
│  Table: Tasks | GSI: userId-index                                 │
├───────────────────────────────────────────────────────────────────┤
│  OBSERVABILITY                                                    │
│  CloudWatch Dashboard (6 widgets) + 2 Alarms + SNS Email         │
│  AWS Budgets ($0.01/month)                                        │
└───────────────────────────────────────────────────────────────────┘
```

---

## 2. Luồng Request Chi tiết

### 2.1 Luồng tải trang (Static Assets)

```
User truy cập https://d1xxx.cloudfront.net
    │
    ▼
[CloudFront Edge Location gần nhất]
    │
    ├── Cache HIT? ──▶ Trả file ngay (Header: X-Cache: Hit from cloudfront)
    │                  Latency: ~5-20ms
    │
    └── Cache MISS? ──▶ CloudFront gọi S3 qua OAC
                            │
                            ▼
                       [S3 Private Bucket]
                       CloudFront ký request bằng SigV4
                       S3 verify chữ ký → trả file
                            │
                            ▼
                       CloudFront cache file tại Edge
                       Trả về User
                       Latency: ~100-300ms (lần đầu)
```

### 2.2 Luồng API — Ví dụ: Tạo công việc mới

```
BƯỚC 1: User nhấn "Tạo mới" → điền form → nhấn "Lưu"
    │
    ▼
BƯỚC 2: JavaScript gửi request
    fetch("https://API_ID.execute-api.../prod/tasks", {
        method: "POST",
        headers: {
            "Authorization": "eyJraWQiOi...",     ← JWT từ sessionStorage
            "Content-Type": "application/json"
        },
        body: '{"title":"Hoàn thành báo cáo","priority":"high"}'
    })
    │
    ▼
BƯỚC 3: API Gateway nhận request
    ├── 1. Throttle check (100 req/s) ──▶ 429 nếu vượt
    ├── 2. CORS check (Origin = CloudFront domain?) ──▶ 403 nếu sai
    ├── 3. Cognito Authorizer verify JWT token
    │       ├── Token hợp lệ + chưa hết hạn → ✅ tiếp tục
    │       └── Token sai/hết hạn → 401 Unauthorized (DỪNG)
    └── 4. Invoke CreateTaskFunction Lambda
    │
    ▼
BƯỚC 4: Lambda xử lý (trong VPC)
    ├── AWS tạo execution environment trong Private Subnet
    │   (Cold start: ~1-2s nếu lần đầu, ~100ms nếu warm)
    ├── Tạo ENI (Elastic Network Interface) trong subnet
    ├── Handler nhận event → parse body → validate → tạo UUID
    └── Gọi DynamoDB PutItem
    │
    ▼
BƯỚC 5: Lambda → DynamoDB (qua VPC Gateway Endpoint)
    Lambda SDK call ──▶ Security Group (outbound 443) ──▶ Route Table
        ──▶ pl-xxxxxx matched ──▶ vpce-xxxxxxxx (Gateway Endpoint)
        ──▶ AWS Private Backbone ──▶ DynamoDB Service
        ──▶ PutItem thành công → StatusCode 200
    │
    ⚡ TOÀN BỘ TRAFFIC KHÔNG BAO GIỜ ĐI QUA INTERNET CÔNG CỘNG
    │
    ▼
BƯỚC 6: Response trả về
    DynamoDB → Lambda (tạo response JSON)
    → API Gateway (thêm CORS headers)
    → HTTPS → Browser
    → JavaScript cập nhật UI (thêm card mới vào danh sách)

Tổng thời gian: ~200-500ms (warm) | ~1-2s (cold start)
```

---

## 3. Auto-Scaling — Lambda và API Gateway

### 3.1 Lambda Scaling

Lambda là **event-driven** — chỉ chạy khi có request:

```
Trạng thái        Lambda Instances    Chi phí
──────────────────────────────────────────────
Không có traffic   0 instances         $0
1 request          1 instance          $0.0000002
10 đồng thời       10 instances        $0.000002
100 đồng thời      100 instances       $0.00002
Traffic giảm       Scale down tự động  →$0
```

**Cold Start:**
- Lần đầu invoke (hoặc sau idle ~15 phút): AWS tạo container mới
- Thời gian: ~1-2 giây (Node.js 20.x + VPC)
- Các request tiếp theo dùng container "warm": ~100-200ms

**Reserved Concurrency = 5:**
- Giới hạn tối đa 5 instances đồng thời cho mỗi function
- Bảo vệ Free Tier — ngăn bị invoke quá nhiều
- Nếu vượt 5 concurrent → request bị throttle (429)

### 3.2 API Gateway như Load Balancer

API Gateway tự động:
1. **Routing:** Nhận request → match method + path → invoke Lambda đúng
2. **Load distribution:** Nhiều request → invoke nhiều Lambda instances song song
3. **Throttling:** Giới hạn rate → bảo vệ backend khỏi overload
4. **SSL termination:** Quản lý HTTPS certificate tự động
5. **Stage management:** Quản lý versions (prod/dev), hỗ trợ rollback

So sánh với ALB truyền thống:
| | API Gateway | ALB |
|---|---|---|
| Chi phí | $3.50/triệu requests | ~$16/tháng cố định |
| Quản lý | Hoàn toàn managed | Cần cấu hình target groups |
| Auth | Cognito Authorizer tích hợp | Cần cấu hình riêng |
| Caching | Có (stage level) | Không |
| Scaling | Tức thời | Cần warm-up |

---

## 4. CDN, OAC và S3 Private

### 4.1 CloudFront CDN

CloudFront là Content Delivery Network với 450+ edge locations toàn cầu:

```
Không có CDN:
User (Việt Nam) ──── Internet ──── S3 (Singapore) = ~50-200ms

Có CDN:
User (Việt Nam) ──── CloudFront Edge (Hồ Chí Minh) = ~5-20ms
                     (file đã cache sẵn tại edge)
```

**Cache behavior:**
| Header | Ý nghĩa |
|--------|---------|
| `X-Cache: Hit from cloudfront` | File trả từ cache edge — nhanh |
| `X-Cache: Miss from cloudfront` | File lấy từ S3 origin — lần đầu |
| `X-Cache: RefreshHit from cloudfront` | Cache hết hạn, lấy lại từ origin |

**Cache invalidation:**
```bash
# Khi cập nhật frontend, xóa cache cũ
aws cloudfront create-invalidation \
    --distribution-id E1ABC \
    --paths "/*"
```

### 4.2 OAC (Origin Access Control)

**Vấn đề:** CloudFront cần đọc file từ S3, nhưng S3 bucket phải private.

**Giải pháp:** OAC — CloudFront ký mỗi request tới S3 bằng SigV4:

```
CloudFront ──(SigV4 signed request)──▶ S3
                                         │
                                    S3 kiểm tra:
                                    1. Bucket Policy cho phép CloudFront?
                                    2. Chữ ký SigV4 hợp lệ?
                                    3. ──▶ Trả file (hoặc 403)
```

**Bucket Policy cho OAC:**
```json
{
    "Condition": {
        "StringEquals": {
            "AWS:SourceArn": "arn:aws:cloudfront::ACCOUNT:distribution/DIST_ID"
        }
    }
}
```

### 4.3 Tại sao S3 phải Private?

| Nếu S3 Public | Nếu S3 Private + OAC |
|---|---|
| ❌ Ai biết URL đều truy cập được | ✅ Chỉ CloudFront truy cập được |
| ❌ Không có access logs | ✅ CloudFront logs đầy đủ |
| ❌ Không có cache CDN | ✅ Cache tại 450+ edge locations |
| ❌ Không gắn được WAF | ✅ Có thể gắn WAF vào CloudFront |
| ❌ Bypass mọi security | ✅ Defense in depth |

---

## 5. VPC Endpoint — Lambda ↔ DynamoDB

### 5.1 Vấn đề

Lambda trong **Private Subnet** (không có Internet Gateway, không có NAT Gateway) → **không thể truy cập internet** → **không thể gọi DynamoDB** (vì DynamoDB là dịch vụ public endpoint).

### 5.2 Giải pháp: VPC Gateway Endpoint

Gateway Endpoint tạo một "cổng" trực tiếp từ VPC tới DynamoDB:

```
CÓ VPC Gateway Endpoint (kiến trúc của chúng ta):

Lambda (Private Subnet)
    → ENI (10.0.1.x)
    → Route Table: pl-xxxxxx → vpce-xxxxxxxx
    → VPC Gateway Endpoint
    → AWS Private Backbone Network
    → DynamoDB

    ✅ Chi phí: $0
    ✅ Không qua internet
    ✅ Latency thấp (~5-10ms)
    ✅ Bảo mật cao

──────────────────────────────────────────

Nếu dùng NAT Gateway (CẤM trong đồ án):

Lambda (Private Subnet)
    → ENI (10.0.1.x)
    → Route Table: 0.0.0.0/0 → nat-xxx
    → NAT Gateway (Public Subnet)
    → Internet Gateway
    → Internet
    → DynamoDB public endpoint

    ❌ Chi phí: $0.045/giờ ≈ $32/tháng
    ❌ Đi qua internet
    ❌ Latency cao hơn
    ❌ Bảo mật thấp hơn
```

### 5.3 So sánh VPC Gateway Endpoint vs NAT Gateway

| Tiêu chí | VPC Gateway Endpoint | NAT Gateway |
|----------|---------------------|-------------|
| Chi phí cố định | **$0** | **~$32/tháng** |
| Chi phí data transfer | $0 | $0.045/GB |
| Đường đi | AWS private backbone | Qua internet |
| Latency | ~5-10ms | ~15-30ms |
| Bảo mật | Traffic nội bộ AWS | Traffic qua internet |
| Dịch vụ hỗ trợ | Chỉ S3 và DynamoDB | Tất cả |
| Loại | Route entry | EC2 instance |
| HA | Tự động | Cần mỗi AZ |

### 5.4 Cách Route Table hoạt động

```
Route Table của Private Subnet:

| Destination          | Target           | Ghi chú                    |
|----------------------|------------------|----------------------------|
| 10.0.0.0/16          | local            | Traffic nội bộ VPC         |
| pl-xxxxxx (DynamoDB) | vpce-xxxxxxxx    | DynamoDB qua Endpoint      |

❌ KHÔNG CÓ: 0.0.0.0/0 → nat-xxx hoặc igw-xxx
→ Lambda KHÔNG có đường ra internet
→ Đây là chủ đích — Lambda chỉ cần DynamoDB
```

---

## 6. Security Layers — Defense in Depth

Hệ thống áp dụng bảo mật **5 lớp**:

```
Lớp 1: CloudFront + OAC
    ├── S3 hoàn toàn private
    ├── Chỉ CloudFront đọc được S3
    └── Có thể gắn WAF

Lớp 2: Cognito Authentication
    ├── User phải đăng nhập
    ├── JWT token có thời hạn
    └── API Gateway Authorizer verify token

Lớp 3: API Gateway
    ├── CORS chỉ cho CloudFront domain
    ├── Throttling (100 req/s)
    └── HTTPS bắt buộc

Lớp 4: IAM Least Privilege
    ├── Mỗi Lambda có Role riêng
    ├── Quyền cụ thể trên ARN cụ thể
    └── Không wildcard

Lớp 5: VPC Network Isolation
    ├── Lambda trong Private Subnet
    ├── Không có internet access
    ├── Security Group: chỉ port 443 → DynamoDB
    └── Traffic qua AWS private backbone
```

---

## 7. High Availability

| Component | HA Mechanism |
|-----------|-------------|
| CloudFront | 450+ edge locations, tự động failover |
| API Gateway | Multi-AZ managed service |
| Lambda | 2 Private Subnets ở 2 AZ khác nhau |
| DynamoDB | Tự động replicate multi-AZ |
| VPC Endpoint | Managed by AWS, multi-AZ |

Không cần cấu hình failover thủ công — tất cả đều **HA by design**.

---

## 8. Cost Analysis

| Dịch vụ | Usage Estimate | Free Tier | Chi phí |
|---------|---------------|-----------|---------|
| Lambda | ~1,000 invocations/tháng | 1M invocations | $0 |
| API Gateway | ~1,000 calls/tháng | 1M calls | $0 |
| DynamoDB | ~100 items, ~1KB each | 25 GB | $0 |
| S3 | ~5 MB frontend | 5 GB | $0 |
| CloudFront | ~100 MB transfer | 1 TB | $0 |
| VPC + Endpoint | — | Miễn phí | $0 |
| Cognito | 2 users | 50K MAU | $0 |
| CloudWatch | 6 metrics, 2 alarms | 10 metrics, 10 alarms | $0 |
| **Tổng** | | | **$0** |
