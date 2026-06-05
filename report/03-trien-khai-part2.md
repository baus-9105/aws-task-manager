### 3.4 Mạng — VPC, Subnets và VPC Gateway Endpoint

#### 3.4.1 Custom VPC

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-VPC` |
| CIDR | `10.0.0.0/16` (65,536 IP addresses) |
| DNS Hostnames | Enabled |
| DNS Resolution | Enabled |

#### 3.4.2 Private Subnets

| Subnet | CIDR | Availability Zone | Mục đích |
|--------|------|-------------------|----------|
| `TaskManager-Private-1` | `10.0.1.0/24` | `ap-southeast-1a` | Lambda execution environment |
| `TaskManager-Private-2` | `10.0.2.0/24` | `ap-southeast-1b` | High Availability — đảm bảo nếu 1 AZ sập, Lambda vẫn chạy ở AZ còn lại |

**Lưu ý quan trọng:** Hai subnet này là **private** — không có Internet Gateway, không có NAT Gateway. Lambda trong subnet này **không thể truy cập internet** — đây là chủ đích, vì Lambda chỉ cần gọi DynamoDB qua VPC Gateway Endpoint.

#### 3.4.3 VPC Gateway Endpoint cho DynamoDB

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-DynamoDB-Endpoint` |
| Service Name | `com.amazonaws.ap-southeast-1.dynamodb` |
| VPC | `TaskManager-VPC` |
| Route Tables | Route table của cả 2 Private Subnets |
| Policy | Full access (mặc định) |
| Status | Available |
| Chi phí | **$0** — Gateway Endpoint miễn phí |

**Cách hoạt động:** Khi Lambda gọi DynamoDB, traffic được hướng qua VPC Gateway Endpoint → đi trên **AWS private backbone** → không bao giờ đi qua internet công cộng. Điều này đảm bảo:
- **Bảo mật**: Dữ liệu không lộ trên internet
- **Hiệu năng**: Latency thấp hơn so với đi qua internet
- **Chi phí**: $0 (so với NAT Gateway ~$32/tháng)

#### 3.4.4 Security Group cho Lambda

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-Lambda-SG` |
| VPC | `TaskManager-VPC` |
| **Inbound Rules** | Không có (Lambda không nhận traffic từ bên ngoài trực tiếp) |
| **Outbound Rules** | Port 443 (HTTPS) → Destination: DynamoDB Prefix List (`pl-xxxxxx`) **only** |

**Tại sao chỉ cho phép outbound tới DynamoDB Prefix List?**
- Lambda chỉ cần gọi DynamoDB → không cần truy cập internet hay dịch vụ khác
- Giới hạn outbound theo nguyên tắc Least Privilege ở tầng mạng
- Prefix List là danh sách IP ranges của DynamoDB do AWS quản lý — tự động cập nhật

#### 3.4.5 Route Table

Route table của Private Subnets chứa 2 entries:

| Destination | Target | Ghi chú |
|-------------|--------|---------|
| `10.0.0.0/16` | local | Traffic nội bộ VPC |
| `pl-xxxxxx` (DynamoDB Prefix List) | `vpce-xxxxxxxx` | Hướng traffic DynamoDB qua Gateway Endpoint |

**Không có route `0.0.0.0/0`** — Lambda không có đường ra internet.

#### 3.4.6 Bằng chứng Networking

> **[NE-1]** Screenshot: VPC > Endpoints — hiển thị `com.amazonaws.ap-southeast-1.dynamodb`, Status: Available
> *(Đính kèm hình ảnh)*

> **[NE-2]** Screenshot: Lambda > Configuration > VPC — hiển thị 2 Subnets và Security Group
> *(Đính kèm hình ảnh)*

> **[NE-3]** Screenshot: VPC > Route Tables — dòng `pl-xxxxxx → vpce-xxxxxxxx`
> *(Đính kèm hình ảnh)*

> **[NE-4]** Screenshot: VPC > NAT Gateways — danh sách trống (không có NAT Gateway nào)
> *(Đính kèm hình ảnh)*

> **[NE-5]** Screenshot: CloudWatch Logs — Lambda invocation thành công, StatusCode 200, không có NetworkingError
> *(Đính kèm hình ảnh)*

---

### 3.5 Cơ sở dữ liệu — Amazon DynamoDB

#### 3.5.1 Cấu hình bảng Tasks

| Thuộc tính | Giá trị |
|------------|---------|
| Tên bảng | `Tasks` |
| Partition Key | `taskId` (String) |
| Billing Mode | Provisioned (Free Tier) |
| Read Capacity Units (RCU) | 5 (nằm trong Free Tier 25 RCU) |
| Write Capacity Units (WCU) | 5 (nằm trong Free Tier 25 WCU) |
| Region | `ap-southeast-1` |

#### 3.5.2 Schema

| Thuộc tính | Kiểu | Vai trò | Mô tả |
|------------|------|---------|-------|
| `taskId` | String | Partition Key | UUID v4 tạo bởi Lambda (`crypto.randomUUID()`) |
| `userId` | String | GSI Partition Key | Cognito User Sub ID |
| `title` | String | Attribute | Tiêu đề công việc |
| `description` | String | Attribute | Chi tiết (tùy chọn) |
| `priority` | String | Attribute | `low` / `medium` / `high` |
| `dueDate` | String | Attribute | ISO format: `2025-06-15` |
| `status` | String | Attribute | `pending` / `done` |
| `createdAt` | String | Attribute | ISO timestamp: `2025-06-10T08:30:00.000Z` |

#### 3.5.3 Global Secondary Index (GSI)

| Thuộc tính | Giá trị |
|------------|---------|
| Tên GSI | `userId-index` |
| Partition Key | `userId` (String) |
| Sort Key | Không có |
| Projection | ALL (project tất cả attributes) |
| RCU | 5 |
| WCU | 5 |

**Tại sao cần GSI?**
- Bảng Tasks có Partition Key là `taskId` — phù hợp cho thao tác trên từng task (Get, Update, Delete)
- Để lấy **tất cả tasks của một user**, cần query theo `userId`
- Nếu không có GSI, phải **Scan toàn bộ bảng** rồi filter → tốn RCU, chậm, không scale
- Với GSI `userId-index`, query theo `userId` chỉ trả về đúng tasks của user đó → hiệu quả O(1)

#### 3.5.4 Dữ liệu khởi tạo sẵn (2 users)

Nhóm đã tạo sẵn 2 user accounts trong Cognito và seed data trong DynamoDB:

**User 1:** `user1@example.com`
| taskId | userId | title | priority | dueDate | status |
|--------|--------|-------|----------|---------|--------|
| `uuid-001` | `cognito-sub-user1` | Hoàn thành báo cáo Cloud | high | 2025-06-20 | pending |
| `uuid-002` | `cognito-sub-user1` | Review slide thuyết trình | medium | 2025-06-18 | done |

**User 2:** `user2@example.com`
| taskId | userId | title | priority | dueDate | status |
|--------|--------|-------|----------|---------|--------|
| `uuid-003` | `cognito-sub-user2` | Chuẩn bị demo project | high | 2025-06-19 | pending |
| `uuid-004` | `cognito-sub-user2` | Đọc tài liệu AWS Lambda | low | 2025-06-25 | pending |

---

### 3.6 Bảo mật — IAM Least Privilege

#### 3.6.1 LambdaTaskRole

Gắn cho: `GetTasksFunction`, `CreateTaskFunction`, `UpdateTaskFunction`, `DeleteTaskFunction`

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "DynamoDBAccess",
            "Effect": "Allow",
            "Action": [
                "dynamodb:GetItem",
                "dynamodb:PutItem",
                "dynamodb:UpdateItem",
                "dynamodb:DeleteItem",
                "dynamodb:Query",
                "dynamodb:Scan"
            ],
            "Resource": [
                "arn:aws:dynamodb:ap-southeast-1:[account-id]:table/Tasks",
                "arn:aws:dynamodb:ap-southeast-1:[account-id]:table/Tasks/index/userId-index"
            ]
        },
        {
            "Sid": "CloudWatchLogs",
            "Effect": "Allow",
            "Action": [
                "logs:CreateLogGroup",
                "logs:CreateLogStream",
                "logs:PutLogEvents"
            ],
            "Resource": "arn:aws:logs:ap-southeast-1:[account-id]:*"
        },
        {
            "Sid": "VPCNetworkInterface",
            "Effect": "Allow",
            "Action": [
                "ec2:CreateNetworkInterface",
                "ec2:DescribeNetworkInterfaces",
                "ec2:DeleteNetworkInterface"
            ],
            "Resource": "*"
        }
    ]
}
```

**Giải thích:**
- `DynamoDBAccess`: Chỉ cho phép 6 actions cụ thể trên **đúng ARN bảng Tasks** và GSI — không dùng `*`
- `CloudWatchLogs`: Cần thiết để Lambda ghi log
- `VPCNetworkInterface`: Bắt buộc khi Lambda chạy trong VPC — Lambda cần tạo ENI (Elastic Network Interface) trong subnet

#### 3.6.2 LambdaBaseRole

Gắn cho: Các Lambda khác (nếu có) — không có quyền DynamoDB.

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "CloudWatchLogs",
            "Effect": "Allow",
            "Action": [
                "logs:CreateLogGroup",
                "logs:CreateLogStream",
                "logs:PutLogEvents"
            ],
            "Resource": "arn:aws:logs:ap-southeast-1:[account-id]:*"
        },
        {
            "Sid": "VPCNetworkInterface",
            "Effect": "Allow",
            "Action": [
                "ec2:CreateNetworkInterface",
                "ec2:DescribeNetworkInterfaces",
                "ec2:DeleteNetworkInterface"
            ],
            "Resource": "*"
        }
    ]
}
```

#### 3.6.3 Bằng chứng IAM

> **[IM-1]** Screenshot: IAM > Roles — hiển thị 2 roles: `LambdaTaskRole` và `LambdaBaseRole`
> *(Đính kèm hình ảnh)*

> **[IM-2]** Screenshot: Policy JSON của `LambdaTaskRole` — trường Resource hiển thị ARN cụ thể `arn:aws:dynamodb:ap-southeast-1:[account-id]:table/Tasks`, không phải `*`
> *(Đính kèm hình ảnh)*

> **[IM-3]** Screenshot: Lambda > Configuration > Permissions — mỗi Lambda function hiển thị tên Role đúng
> *(Đính kèm hình ảnh)*

---

### 3.7 Xác thực — Amazon Cognito

#### 3.7.1 Cognito User Pool

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-UserPool` |
| Pool ID | `ap-southeast-1_XXXXXXXXX` |
| Sign-in options | Email |
| Password policy | Minimum 8 characters, uppercase, lowercase, number |
| MFA | Off (đơn giản hóa cho đồ án) |
| Self-registration | Enabled |
| Email verification | Required |

#### 3.7.2 App Client

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-WebClient` |
| Client ID | `xxxxxxxxxxxxxxxxxxxxxxxxxx` |
| Client secret | None (public client cho SPA) |
| Auth flows | `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH` |

#### 3.7.3 API Gateway Cognito Authorizer

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `CognitoAuthorizer` |
| Type | Cognito |
| User Pool | `TaskManager-UserPool` |
| Token source | `Authorization` header |

Tất cả routes `/tasks` và `/tasks/{id}` đều được gắn Cognito Authorizer. Request không có JWT token hợp lệ sẽ nhận phản hồi `401 Unauthorized`.

#### 3.7.4 Bằng chứng Cognito

> **[CO-1]** Screenshot: Cognito > User Pools — hiển thị `TaskManager-UserPool` và Pool ID
> *(Đính kèm hình ảnh)*

> **[CO-2]** Screenshot: API Gateway > Authorizers — hiển thị `CognitoAuthorizer` liên kết với User Pool
> *(Đính kèm hình ảnh)*

> **[CO-3]** Kiểm tra API không có token:
> ```bash
> $ curl -X GET https://xxxxxxxxxx.execute-api.ap-southeast-1.amazonaws.com/prod/tasks
> {"message":"Unauthorized"}
> # HTTP Status: 401
> ```
> *(Đính kèm screenshot)*

> **[CO-4]** Kiểm tra API có token hợp lệ:
> ```bash
> $ curl -X GET https://xxxxxxxxxx.execute-api.ap-southeast-1.amazonaws.com/prod/tasks \
>   -H "Authorization: eyJraWQiOi..."
> {"message":"Tasks retrieved successfully","tasks":[...]}
> # HTTP Status: 200
> ```
> *(Đính kèm screenshot)*

---

### 3.8 API Gateway

#### 3.8.1 Cấu hình REST API

| Thuộc tính | Giá trị |
|------------|---------|
| Tên | `TaskManager-API` |
| Type | REST API |
| Endpoint Type | Regional |
| Stage | `prod` |
| HTTPS | Tự động (API Gateway cấp SSL certificate) |

#### 3.8.2 Resource và Method Mapping

```
/
├── /tasks
│   ├── GET    → GetTasksFunction    (Cognito Authorizer)
│   ├── POST   → CreateTaskFunction  (Cognito Authorizer)
│   └── OPTIONS → Mock Integration   (CORS preflight)
└── /tasks/{id}
    ├── PUT    → UpdateTaskFunction  (Cognito Authorizer)
    ├── DELETE → DeleteTaskFunction  (Cognito Authorizer)
    └── OPTIONS → Mock Integration   (CORS preflight)
```

#### 3.8.3 Throttling

| Tham số | Giá trị | Lý do |
|---------|---------|-------|
| Rate | 100 req/s | Giới hạn thông lượng — đủ cho ứng dụng demo |
| Burst | 50 | Cho phép 50 request đồng thời tối đa |

#### 3.8.4 CORS Configuration

| Header | Giá trị |
|--------|---------|
| `Access-Control-Allow-Origin` | `https://d1abc123xyz.cloudfront.net` |
| `Access-Control-Allow-Headers` | `Content-Type,Authorization` |
| `Access-Control-Allow-Methods` | `GET,POST,PUT,DELETE,OPTIONS` |

**Lưu ý:** CORS Origin được set chính xác là CloudFront domain — **không dùng `*`**. Điều này ngăn chặn cross-origin requests từ domain không được phép.

#### 3.8.5 Lambda Reserved Concurrency

**Reserved Concurrency là gì?**

Reserved Concurrency là số lượng instance tối đa mà một Lambda function có thể chạy đồng thời. AWS Lambda mặc định cho phép 1,000 concurrent executions cho toàn account (trong region). Khi set Reserved Concurrency cho một function, AWS sẽ:
1. **Dành riêng** số slot đó cho function — đảm bảo function luôn có capacity
2. **Giới hạn** function không vượt quá số slot đó — bảo vệ các function khác và kiểm soát chi phí

**Giá trị đã chọn: 5**

**Lý do:**
- Ứng dụng demo với 2 users, traffic rất thấp → 5 concurrent executions là quá đủ
- Giới hạn này ngăn chặn việc Lambda bị invoke quá nhiều (do lỗi hoặc tấn công) → bảo vệ Free Tier
- Không đặt quá thấp (1-2): Có thể gây throttling khi nhiều request đồng thời, đặc biệt khi có cold start
- Không đặt quá cao (100+): Lãng phí quota account và mất kiểm soát chi phí
- Giá trị 5 cân bằng giữa availability và cost protection trong môi trường Free Tier
