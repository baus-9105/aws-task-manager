### 3.9 Giám sát — CloudWatch và SNS

#### 3.9.1 CloudWatch Dashboard — `TaskManager-Dashboard`

Dashboard gồm 6 widgets hiển thị dữ liệu thực từ hệ thống:

| # | Widget | Metric | Namespace | Statistic | Period | Mục đích |
|---|--------|--------|-----------|-----------|--------|----------|
| 1 | Lambda Invocations | `Invocations` | AWS/Lambda | Sum | 5 min | Tổng số request — theo dõi lưu lượng |
| 2 | Lambda Duration | `Duration` | AWS/Lambda | p50, p99 | 5 min | Thời gian xử lý — phát hiện cold start và performance issues |
| 3 | Lambda Errors | `Errors` | AWS/Lambda | Sum | 5 min | Số lỗi runtime — cần = 0 trong điều kiện bình thường |
| 4 | Lambda Throttles | `Throttles` | AWS/Lambda | Sum | 5 min | Request bị từ chối do concurrency limit |
| 5 | API Latency | `Latency` | AWS/ApiGateway | p50, p99 | 5 min | Thời gian phản hồi toàn trình (bao gồm API GW overhead) |
| 6 | API 4xx/5xx | `4XXError`, `5XXError` | AWS/ApiGateway | Sum | 5 min | Tỷ lệ lỗi client (4xx) và server (5xx) |

> **Screenshot Dashboard:** *(Đính kèm hình ảnh CloudWatch Dashboard với dữ liệu thực)*

#### 3.9.2 CloudWatch Alarms

**Alarm 1: Lambda-Error-Alarm**

| Thuộc tính | Giá trị |
|------------|---------|
| Metric | `Errors` (AWS/Lambda) |
| Statistic | Sum |
| Period | 5 phút |
| Threshold | > 10 |
| Action | Gửi email qua SNS topic `TaskManager-Alerts` |
| Trạng thái hiện tại | OK |

**Alarm 2: API-5xx-Alarm**

| Thuộc tính | Giá trị |
|------------|---------|
| Metric | `5XXError` (AWS/ApiGateway) |
| Statistic | Sum |
| Period | 5 phút |
| Threshold | > 5 |
| Action | Gửi email qua SNS topic `TaskManager-Alerts` |
| Trạng thái hiện tại | OK |

**SNS Topic:**
- Tên: `TaskManager-Alerts`
- Protocol: Email
- Endpoint: `[email@example.com]`
- Subscription confirmed: ✅

> **Screenshot 2 Alarms:** *(Đính kèm hình ảnh 2 alarms ở trạng thái OK)*

#### 3.9.3 Bằng chứng Log

**Log request thành công:**
```
START RequestId: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx Version: $LATEST
2025-06-15T10:30:00.000Z  INFO  GetTasks invoked
2025-06-15T10:30:00.150Z  INFO  Query successful. Items found: 2
END RequestId: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
REPORT RequestId: xxxxxxxx  Duration: 150.23 ms  Billed Duration: 151 ms  Memory Size: 128 MB  Max Memory Used: 72 MB  Init Duration: 450.00 ms
```

**Log request lỗi (thiếu trường bắt buộc):**
```
START RequestId: yyyyyyyy-yyyy-yyyy-yyyy-yyyyyyyyyyyy Version: $LATEST
2025-06-15T10:35:00.000Z  INFO  CreateTask invoked
2025-06-15T10:35:00.050Z  ERROR  Missing required field: title
END RequestId: yyyyyyyy-yyyy-yyyy-yyyy-yyyyyyyyyyyy
REPORT RequestId: yyyyyyyy  Duration: 50.10 ms  Billed Duration: 51 ms  Memory Size: 128 MB  Max Memory Used: 70 MB
```

> **Screenshot log thành công:** *(Đính kèm hình CloudWatch Logs)*
> **Screenshot log lỗi:** *(Đính kèm hình CloudWatch Logs)*

---

### 3.10 Kiểm soát Chi phí

#### 3.10.1 AWS Budget

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-Monthly-Budget` |
| Budget type | Cost budget |
| Amount | $0.01 / tháng |
| Alert 1 | 80% ($0.008) → email notification |
| Alert 2 | 100% ($0.01) → email notification |

> **Screenshot AWS Budget:** *(Đính kèm trang cấu hình Budget)*

#### 3.10.2 Biện pháp kiểm soát chi phí

| Biện pháp | Cách thực hiện | Tiết kiệm |
|-----------|----------------|-----------|
| VPC Gateway Endpoint thay NAT Gateway | Đã cấu hình | ~$32/tháng |
| Lambda Reserved Concurrency = 5 | Giới hạn max invocations | Ngăn runaway costs |
| API Gateway Throttling | Rate 100, Burst 50 | Ngăn DDoS costs |
| DynamoDB Provisioned (Free Tier) | 5 RCU / 5 WCU | $0 (trong Free Tier) |
| CloudFront Free Tier | 1 TB transfer/tháng | $0 cho demo |
| AWS Budget alerts | Email ở 80% và 100% | Cảnh báo sớm |

#### 3.10.3 Báo cáo Chi phí

> **Screenshot AWS Cost Explorer / Billing Dashboard:** *(Đính kèm)*
>
> **Tổng chi phí trong suốt thời gian dự án: $0.00**
>
> Tất cả dịch vụ sử dụng đều nằm trong giới hạn Free Tier. Không có chi phí phát sinh.

---

## Chương 4: Giải thích Kiến trúc — Bốn Khái niệm Cốt lõi

### 4.1 Luồng Request (Request Flow)

**Tình huống: Người dùng nhấn "Tạo công việc" trên giao diện web**

```
Bước 1: Trình duyệt → CloudFront
├── User mở https://d1abc123xyz.cloudfront.net
├── CloudFront kiểm tra cache:
│   ├── Cache HIT → Trả file HTML/CSS/JS ngay (không gọi S3)
│   └── Cache MISS → CloudFront gọi S3 qua OAC → cache lại → trả về
└── Trình duyệt render giao diện

Bước 2: User điền form "Tạo công việc" → Nhấn nút Submit
├── JavaScript lấy JWT token từ sessionStorage
├── Gửi POST request tới API Gateway:
│   POST https://xxxxxxxxxx.execute-api.ap-southeast-1.amazonaws.com/prod/tasks
│   Headers: {
│       "Authorization": "eyJraWQiOi...",      ← JWT token
│       "Content-Type": "application/json"
│   }
│   Body: {
│       "title": "Hoàn thành báo cáo",
│       "priority": "high",
│       "dueDate": "2025-06-20"
│   }

Bước 3: API Gateway nhận request
├── Kiểm tra throttling (100 req/s, burst 50) → OK
├── Kiểm tra CORS origin → OK (từ CloudFront domain)
├── Gọi Cognito Authorizer → verify JWT token
│   ├── Token hợp lệ → Tiếp tục
│   └── Token không hợp lệ → Trả 401 Unauthorized (dừng tại đây)
└── Invoke CreateTaskFunction Lambda

Bước 4: Lambda xử lý trong VPC
├── AWS khởi tạo Lambda execution environment trong Private Subnet
│   (nếu cold start: tạo ENI trong subnet → ~1-2s lần đầu)
├── Lambda nhận event từ API Gateway
├── Parse request body + lấy userId từ Cognito claims
├── Tạo UUID cho taskId
├── Gọi DynamoDB PutItem

Bước 5: Lambda → VPC Gateway Endpoint → DynamoDB
├── Lambda SDK gọi DynamoDB endpoint
├── Traffic đi qua Security Group (outbound port 443 → DynamoDB Prefix List)
├── Route Table hướng traffic tới VPC Gateway Endpoint (vpce-xxxxxxxx)
├── Traffic đi trên AWS private backbone → tới DynamoDB service
├── DynamoDB thực hiện PutItem → trả về StatusCode 200
└── ⚡ Toàn bộ quá trình không đi qua internet công cộng

Bước 6: Response trả về
├── Lambda tạo response JSON: { statusCode: 201, body: { task: {...} } }
├── API Gateway nhận response → thêm CORS headers
├── Trả về trình duyệt qua HTTPS
└── JavaScript cập nhật giao diện hiển thị task mới
```

**Tổng thời gian trung bình:** ~200-500ms (cold start: ~1-2s lần đầu)

---

### 4.2 Tự mở rộng Serverless (Auto-Scaling)

#### Lambda Auto-Scaling

AWS Lambda có khả năng tự mở rộng (auto-scale) hoàn toàn tự động, không cần cấu hình:

**Khi không có traffic (idle):**
- Lambda function tồn tại dưới dạng **code package** trong S3
- Không có instance nào đang chạy → **chi phí = $0**
- Khác biệt cơ bản với EC2: EC2 luôn chạy và tính tiền 24/7

**Khi có 1 request đến:**
- AWS khởi tạo 1 **execution environment** (container) — gọi là **cold start**
- Cold start bao gồm: tạo container → tải code → init runtime → chạy handler
- Thời gian cold start cho Node.js 20.x + VPC: ~1-2 giây
- Sau khi xử lý xong, container được giữ "warm" khoảng 5-15 phút

**Khi có N request đồng thời:**
- Lambda tạo **N execution environments song song** — mỗi request 1 instance
- Ví dụ: 100 request cùng lúc → 100 Lambda instances chạy song song
- Scale-up gần như tức thời (burst capacity: 500-3000 tùy region)
- Giới hạn: Account-level concurrency = 1,000 (có thể tăng)

**Khi traffic giảm:**
- Các container không được sử dụng sẽ bị AWS thu hồi sau vài phút
- Scale down tự động về 0 → **chi phí về 0**

```
Traffic     Lambda Instances
  ↑ 100 ──→  ████████████████████  (100 instances)
  │  50 ──→  ██████████           (50 instances)
  │  10 ──→  ██                   (10 instances)
  │   1 ──→  █                    (1 instance)
  │   0 ──→                       (0 instances, $0)
  └──────────────────────────── Time →
```

#### API Gateway như Load Balancer

API Gateway đóng vai trò load balancer tự động:
- **Routing**: Nhận request → xác định method + path → invoke Lambda tương ứng
- **Concurrency management**: Khi nhiều request cùng lúc, API Gateway invoke nhiều Lambda instances song song
- **Throttling**: Giới hạn rate (100 req/s) và burst (50) → bảo vệ backend
- **SSL termination**: Tự động quản lý HTTPS certificate
- **Stage management**: Quản lý các phiên bản API (prod, dev) — cho phép rollback

Khác biệt với Load Balancer truyền thống (ALB/NLB):
| Khía cạnh | ALB/NLB | API Gateway |
|-----------|---------|-------------|
| Quản lý | Cần cấu hình target group, health check | Hoàn toàn managed |
| Chi phí | ~$16/tháng + data processing | Pay-per-request ($3.50/triệu) |
| Scaling | Tự scale nhưng cần warm-up | Tức thời |
| Tính năng | Layer 4/7 routing | Request transform, auth, throttle, cache |

---

### 4.3 CDN và OAC (CloudFront)

#### CloudFront Caching — HIT vs MISS

CloudFront là mạng phân phối nội dung (CDN) với 450+ edge locations toàn cầu:

```
Request 1 (Cache MISS):
User → Edge Location (Singapore) → [Không có cache] → Origin (S3) → Trả file
                                                                  → Cache tại Edge

Request 2 (Cache HIT):
User → Edge Location (Singapore) → [Có cache!] → Trả file ngay lập tức
                                   (Không gọi S3)
```

- **Cache MISS**: File chưa có trong cache → CloudFront gọi về S3 origin → lưu cache → trả về user. Header response: `X-Cache: Miss from cloudfront`
- **Cache HIT**: File đã có trong cache → trả về ngay từ edge location gần user nhất → giảm latency đáng kể. Header response: `X-Cache: Hit from cloudfront`
- **Cache invalidation**: Khi cần cập nhật frontend, dùng CloudFront Invalidation để xóa cache cũ

#### Origin Access Control (OAC) — Là gì và Tại sao cần?

**OAC là gì?**

OAC (Origin Access Control) là cơ chế bảo mật của CloudFront, cho phép CloudFront truy cập S3 bucket **mà không cần** bucket phải public. OAC sử dụng IAM-based authentication: CloudFront ký (sign) mỗi request tới S3 bằng SigV4, và S3 xác minh chữ ký trước khi trả file.

**Tại sao cần OAC?**

Nếu không có OAC, để CloudFront đọc được từ S3, ta phải:
- ❌ Bật Static Website Hosting trên S3 → bucket trở thành public
- ❌ Bất kỳ ai biết URL S3 đều truy cập được trực tiếp → bypass CloudFront
- ❌ Mất kiểm soát: không có access logs, không có throttling, không có WAF

Với OAC:
- ✅ S3 bucket hoàn toàn private (Block All Public Access = ON)
- ✅ Chỉ CloudFront (qua OAC) mới đọc được từ S3
- ✅ User buộc phải truy cập qua CloudFront → có logs, có cache, có bảo mật
- ✅ URL S3 trực tiếp trả về 403 Forbidden

**Tại sao S3 phải private?**

1. **Bảo mật**: Ngăn truy cập trực tiếp → kiểm soát hoàn toàn ai truy cập gì
2. **Audit**: Mọi truy cập đều qua CloudFront → có access logs đầy đủ
3. **Performance**: Buộc traffic qua CDN → user luôn được phục vụ từ edge location gần nhất
4. **Cost control**: CloudFront cache giảm số request tới S3 → giảm S3 GET costs
5. **Security layers**: Có thể gắn AWS WAF vào CloudFront để chặn tấn công

---

### 4.4 VPC Endpoint — Kết nối DynamoDB qua Private Backbone

#### Vấn đề: Lambda trong Private Subnet không có internet

Khi Lambda được đặt trong Private Subnet (không có Internet Gateway, không có NAT Gateway), Lambda **không thể truy cập** bất kỳ dịch vụ AWS nào qua internet — bao gồm DynamoDB.

**Nhưng Lambda cần gọi DynamoDB!** → Giải pháp: VPC Gateway Endpoint.

#### VPC Gateway Endpoint là gì?

VPC Gateway Endpoint là "cổng" nối trực tiếp từ VPC tới dịch vụ AWS (DynamoDB hoặc S3) mà **không đi qua internet**. Traffic được route qua **AWS private backbone network** — cơ sở hạ tầng mạng riêng của AWS, hoàn toàn tách biệt khỏi internet công cộng.

#### Đường đi của Traffic

```
CÓ VPC Endpoint (đúng — đồ án này):
Lambda → ENI (Private Subnet) → Route Table → VPC Gateway Endpoint
       → AWS Private Backbone → DynamoDB
       ✅ Không qua internet
       ✅ Chi phí: $0
       ✅ Latency thấp
       ✅ Bảo mật cao

KHÔNG CÓ VPC Endpoint + dùng NAT Gateway (sai — không được dùng):
Lambda → ENI (Private Subnet) → Route Table → NAT Gateway (Public Subnet)
       → Internet Gateway → Internet → DynamoDB
       ❌ Traffic qua internet
       ❌ Chi phí: ~$32/tháng (NAT Gateway)
       ❌ Latency cao hơn
       ❌ Bảo mật thấp hơn
```

#### So sánh VPC Gateway Endpoint vs NAT Gateway

| Tiêu chí | VPC Gateway Endpoint | NAT Gateway |
|----------|---------------------|-------------|
| **Chi phí cố định** | $0 | $0.045/giờ ≈ $32/tháng |
| **Chi phí data** | $0 | $0.045/GB |
| **Đường đi traffic** | AWS private backbone | Qua internet |
| **Bảo mật** | Cao — traffic không bao giờ rời AWS | Thấp hơn — traffic qua internet |
| **Latency** | Thấp | Cao hơn (thêm NAT hop) |
| **Dịch vụ hỗ trợ** | Chỉ S3 và DynamoDB | Tất cả dịch vụ AWS |
| **Loại** | Route-based (thêm entry vào Route Table) | Instance-based (chạy trong Public Subnet) |
| **HA** | Tự động (managed by AWS) | Cần tạo ở mỗi AZ |

**Kết luận**: Với đồ án này, Lambda chỉ cần kết nối DynamoDB → VPC Gateway Endpoint là giải pháp **tối ưu nhất** về chi phí ($0), bảo mật (private backbone) và hiệu năng (low latency).

---

## Chương 5: Kiểm thử và Kết quả

### 5.1 Kiểm thử CRUD

| Test Case | Method | Input | Expected | Actual | Kết quả |
|-----------|--------|-------|----------|--------|---------|
| Tạo task | POST /tasks | `{ "title": "Test task", "priority": "high", "dueDate": "2025-06-20" }` | 201 Created | 201 Created | ✅ Pass |
| Lấy tasks | GET /tasks | (JWT token) | 200 OK + tasks array | 200 OK + tasks array | ✅ Pass |
| Cập nhật task | PUT /tasks/:id | `{ "title": "Updated", "status": "done" }` | 200 OK | 200 OK | ✅ Pass |
| Xóa task | DELETE /tasks/:id | (taskId in path) | 200 OK | 200 OK | ✅ Pass |
| Tạo task thiếu title | POST /tasks | `{ "priority": "low" }` | 400 Bad Request | 400 Bad Request | ✅ Pass |
| API không token | GET /tasks | (no auth header) | 401 Unauthorized | 401 Unauthorized | ✅ Pass |
| Lọc theo priority | GET /tasks (frontend filter) | Filter: "high" | Chỉ hiện tasks high | Chỉ hiện tasks high | ✅ Pass |
| Lọc theo dueDate | GET /tasks (frontend filter) | Filter: "2025-06-20" | Chỉ hiện tasks ngày đó | Chỉ hiện tasks ngày đó | ✅ Pass |

### 5.2 Kiểm thử bảo mật

| Test Case | Expected | Actual | Kết quả |
|-----------|----------|--------|---------|
| Truy cập S3 URL trực tiếp | 403 Forbidden | 403 Forbidden | ✅ Pass |
| Truy cập CloudFront URL | 200 OK | 200 OK | ✅ Pass |
| API call không token | 401 Unauthorized | 401 Unauthorized | ✅ Pass |
| API call token hết hạn | 401 Unauthorized | 401 Unauthorized | ✅ Pass |
| API call token hợp lệ | 200 OK | 200 OK | ✅ Pass |

---

## Chương 6: Kết luận

### 6.1 Kết quả đạt được

Nhóm đã hoàn thành đầy đủ các yêu cầu của đồ án:

1. ✅ **Ứng dụng web hoạt động**: CRUD đầy đủ, responsive UI, lọc theo priority và dueDate
2. ✅ **100% Serverless**: Không sử dụng EC2, toàn bộ managed services
3. ✅ **Bảo mật nhiều lớp**: OAC (Edge) → Cognito (Auth) → IAM Least Privilege (Compute) → VPC isolation (Network)
4. ✅ **Cô lập mạng**: Lambda ↔ DynamoDB qua VPC Gateway Endpoint, không qua internet
5. ✅ **Zero Cost**: Tổng chi phí = $0, tuân thủ Free Tier
6. ✅ **Observability**: CloudWatch Dashboard 6 widgets, 2 Alarms, SNS email
7. ✅ **16 bằng chứng**: Đầy đủ SE-1→4, CO-1→4, NE-1→5, IM-1→3

### 6.2 Bài học kinh nghiệm

1. **VPC + Lambda**: Cấu hình VpcConfig cho Lambda là bước dễ quên nhưng quan trọng nhất — nếu thiếu, toàn bộ networking design trở nên vô nghĩa
2. **IAM Least Privilege**: Viết policy cụ thể (ARN resource) tuy mất thời gian hơn wildcard nhưng đảm bảo an toàn cho production
3. **Cost-first design**: Mọi quyết định kiến trúc cần cân nhắc chi phí — VPC Endpoint thay NAT Gateway là ví dụ điển hình
4. **Cognito integration**: Tích hợp Cognito trên vanilla JavaScript phức tạp hơn dự kiến — cần hiểu rõ luồng token (IdToken, AccessToken, RefreshToken)

### 6.3 Hướng phát triển

- Thêm CI/CD pipeline với AWS CodePipeline
- Sử dụng Infrastructure as Code (CloudFormation/SAM/CDK)
- Thêm WebSocket cho real-time updates
- Implement caching layer với DynamoDB Accelerator (DAX)
- Thêm WAF vào CloudFront để chống tấn công

---

## Phụ lục

### A. Tổng hợp 16 Bằng chứng

| ID | Mục | Hạng mục | Trang |
|----|-----|----------|-------|
| SE-1 | S3 Block Public Access — 4 checkbox ON | Triển khai | Mục 3.2.4 |
| SE-2 | URL S3 → 403 Forbidden | Triển khai | Mục 3.2.4 |
| SE-3 | URL CloudFront → 200 OK | Triển khai | Mục 3.2.4 |
| SE-4 | OAC gắn vào CloudFront | Triển khai | Mục 3.2.4 |
| CO-1 | Cognito User Pool đã tạo | Triển khai/Bảo mật | Mục 3.7.4 |
| CO-2 | API Gateway Cognito Authorizer | Triển khai/Bảo mật | Mục 3.7.4 |
| CO-3 | API không token → 401 | Triển khai/Bảo mật | Mục 3.7.4 |
| CO-4 | API có token → 200 | Triển khai/Bảo mật | Mục 3.7.4 |
| NE-1 | VPC Endpoint DynamoDB — Available | Kiến trúc | Mục 3.4.6 |
| NE-2 | Lambda VpcConfig — Subnets + SG | Kiến trúc | Mục 3.4.6 |
| NE-3 | Route Table pl-xxx → vpce-xxx | Kiến trúc | Mục 3.4.6 |
| NE-4 | Không có NAT Gateway | Chi phí | Mục 3.4.6 |
| NE-5 | CloudWatch log DynamoDB call 200 | Giám sát | Mục 3.4.6 |
| IM-1 | 2 IAM Roles riêng biệt | Triển khai | Mục 3.6.3 |
| IM-2 | Policy JSON — ARN cụ thể | Triển khai | Mục 3.6.3 |
| IM-3 | Lambda gắn đúng Role | Triển khai | Mục 3.6.3 |

### B. Lịch sử prompt GenAI

> *(Đính kèm file export lịch sử chat hoặc screenshot — bắt buộc nếu có sử dụng AI)*

### C. Tài liệu tham khảo

1. AWS Documentation — Lambda: https://docs.aws.amazon.com/lambda/
2. AWS Documentation — DynamoDB: https://docs.aws.amazon.com/dynamodb/
3. AWS Documentation — CloudFront OAC: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html
4. AWS Documentation — VPC Endpoints: https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html
5. AWS Documentation — Cognito: https://docs.aws.amazon.com/cognito/
6. AWS Documentation — API Gateway: https://docs.aws.amazon.com/apigateway/
