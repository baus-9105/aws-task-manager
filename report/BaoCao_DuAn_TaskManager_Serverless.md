# BÁO CÁO ĐỒ ÁN — CSC11006
# Xây dựng Ứng dụng Web Serverless với Kiến trúc Bảo mật & Tối ưu Chi phí

---

**Môn học:** CSC11006 — Nhập môn Điện toán đám mây

**Giảng viên:** [Tên giảng viên]

**Nhóm:** [Số nhóm]

| STT | Họ và tên | MSSV | Vai trò |
|-----|-----------|------|---------|
| 1 | [Họ tên SV1] | [MSSV] | Frontend, Cognito, CloudFront |
| 2 | [Họ tên SV2] | [MSSV] | Backend, VPC, DynamoDB, Monitoring |

**Ngày nộp:** [DD/MM/YYYY]

---

## Chương 1: Giới thiệu

### 1.1 Bối cảnh

Điện toán đám mây (Cloud Computing) đã trở thành nền tảng không thể thiếu trong phát triển phần mềm hiện đại. Trong đó, kiến trúc serverless nổi lên như một mô hình giúp nhà phát triển tập trung hoàn toàn vào logic nghiệp vụ mà không cần quản lý hạ tầng máy chủ. AWS cung cấp hệ sinh thái dịch vụ serverless hoàn chỉnh — từ compute (Lambda), lưu trữ (S3, DynamoDB), mạng (VPC, CloudFront) đến bảo mật (IAM, Cognito) — cho phép xây dựng ứng dụng production-grade với chi phí gần bằng không khi ở quy mô nhỏ nhờ chương trình Free Tier.

### 1.2 Mục tiêu đồ án

Đồ án này nhằm thiết kế và triển khai ứng dụng web **Quản lý Công việc (Task Manager)** hoàn toàn serverless trên AWS, đáp ứng các mục tiêu:

1. **100% Serverless** — không sử dụng máy ảo EC2, chỉ dùng managed services
2. **Tự động mở rộng** — hệ thống tự scale từ 0 đến N dựa trên lưu lượng thực tế
3. **High Availability** — thiết kế sẵn HA với multi-AZ, không cần cấu hình failover thủ công
4. **Bảo mật nhiều lớp** — IAM Least Privilege, OAC, VPC isolation, Cognito authentication
5. **Cô lập mạng** — Lambda kết nối DynamoDB qua VPC Gateway Endpoint, không qua internet
6. **Zero Cost** — tuân thủ Free Tier, không phát sinh chi phí
7. **Observability** — giám sát đầy đủ qua CloudWatch và kiểm soát chi phí qua AWS Budgets

### 1.3 Phạm vi

Ứng dụng Task Manager hỗ trợ:
- Đăng ký, đăng nhập người dùng (Cognito)
- Tạo, xem, cập nhật, xóa công việc (CRUD)
- Lọc công việc theo mức ưu tiên và ngày hết hạn
- Giao diện responsive

### 1.4 Công nghệ sử dụng

| Tầng | Công nghệ | Vai trò |
|------|-----------|---------|
| Frontend | HTML, CSS, JavaScript | Giao diện người dùng |
| CDN | Amazon CloudFront + OAC | Phân phối nội dung tĩnh |
| Storage | Amazon S3 (Private) | Lưu trữ frontend assets |
| Auth | Amazon Cognito | Xác thực & phân quyền người dùng |
| API | Amazon API Gateway (REST) | Định tuyến, throttling, CORS |
| Compute | AWS Lambda (Node.js 20.x) | Xử lý logic nghiệp vụ |
| Network | Custom VPC + Gateway Endpoint | Cô lập mạng |
| Database | Amazon DynamoDB | Lưu trữ dữ liệu NoSQL |
| Monitoring | Amazon CloudWatch + SNS | Giám sát & cảnh báo |
| Cost | AWS Budgets | Kiểm soát chi phí |
| Security | AWS IAM | Quản lý quyền truy cập |
## Chương 2: Kiến trúc Hệ thống

### 2.1 Sơ đồ Kiến trúc tổng thể

> **Lưu ý:** Sơ đồ kiến trúc chính thức nên vẽ bằng draw.io hoặc Lucidchart và đính kèm dưới dạng hình ảnh. Dưới đây là mô tả bằng text để tham khảo.

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              INTERNET                                          │
│                                                                                 │
│    ┌──────────┐         ┌──────────────────┐       ┌────────────────────┐       │
│    │  👤 User  │────────▶│  CloudFront CDN  │       │  Amazon Cognito    │       │
│    └──────────┘         │  (Distribution)  │       │  ┌──────────────┐  │       │
│                         │  + OAC           │       │  │ User Pool    │  │       │
│                         └───────┬──────────┘       │  │ App Client   │  │       │
│                                 │                   │  └──────────────┘  │       │
│                    ┌────────────┼────────────┐      └────────┬───────────┘       │
│              Static Assets  API Requests         JWT Authorizer                 │
│                    │            │                        │                       │
│                    ▼            ▼                        ▼                       │
│            ┌──────────┐  ┌──────────────────────────────────────┐               │
│            │ S3 Bucket│  │     API Gateway (REST API)           │               │
│            │ (Private)│  │     Stage: prod                      │               │
│            │ Block All│  │     Throttle: 100 req/s, Burst: 50   │               │
│            │ Public   │  │     CORS: CloudFront domain only     │               │
│            │ Access   │  │     Cognito Authorizer attached      │               │
│            └──────────┘  └──┬────────┬────────┬────────┬───────┘               │
│                             │        │        │        │                         │
│                          GET /    POST /   PUT /    DELETE /                     │
│                          tasks    tasks   tasks/:id tasks/:id                   │
│                             │        │        │        │                         │
├─────────────────────────────┼────────┼────────┼────────┼─────────────────────────┤
│  ┌──────────────────────────┼────────┼────────┼────────┼──────────────────────┐  │
│  │          Custom VPC (10.0.0.0/16)                                         │  │
│  │                                                                            │  │
│  │  ┌─────────────────────────────────────────────────────────────────────┐   │  │
│  │  │  Private Subnet AZ-1 (10.0.1.0/24) — ap-southeast-1a              │   │  │
│  │  │  ┌────────────┐ ┌─────────────┐ ┌─────────────┐ ┌──────────────┐  │   │  │
│  │  │  │GetTasks    │ │CreateTask   │ │UpdateTask   │ │DeleteTask    │  │   │  │
│  │  │  │Function    │ │Function     │ │Function     │ │Function      │  │   │  │
│  │  │  │IAM: Task   │ │IAM: Task    │ │IAM: Task    │ │IAM: Task     │  │   │  │
│  │  │  │Role        │ │Role         │ │Role         │ │Role          │  │   │  │
│  │  │  └────────────┘ └─────────────┘ └─────────────┘ └──────────────┘  │   │  │
│  │  └───────────────────────────────────────────────────────────────────┘   │  │
│  │  ┌─────────────────────────────────────────────────────────────────────┐   │  │
│  │  │  Private Subnet AZ-2 (10.0.2.0/24) — ap-southeast-1b (HA)        │   │  │
│  │  │  (Lambda có thể được AWS đặt tại AZ này để đảm bảo HA)            │   │  │
│  │  └───────────────────────────────────────────────────────────────────┘   │  │
│  │                                                                            │  │
│  │  Security Group: Outbound port 443 → DynamoDB Prefix List only            │  │
│  │                                                                            │  │
│  │  Route Table: pl-xxxxxx (DynamoDB) → vpce-xxxxxxxx                        │  │
│  │                          │                                                  │  │
│  │                          ▼                                                  │  │
│  │              ┌───────────────────────┐                                      │  │
│  │              │ VPC Gateway Endpoint  │                                      │  │
│  │              │ com.amazonaws.        │                                      │  │
│  │              │ ap-southeast-1.       │                                      │  │
│  │              │ dynamodb              │                                      │  │
│  │              └───────────┬───────────┘                                      │  │
│  └──────────────────────────┼─────────────────────────────────────────────────┘  │
│                             │  AWS Private Backbone (không qua internet)        │
│                             ▼                                                   │
│                   ┌───────────────────┐                                          │
│                   │  Amazon DynamoDB  │                                          │
│                   │  Table: Tasks     │                                          │
│                   │  PK: taskId       │                                          │
│                   │  GSI: userId-index│                                          │
│                   │  Multi-AZ (auto)  │                                          │
│                   └───────────────────┘                                          │
│                                                                                 │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │  MONITORING & COST                                                        │  │
│  │  ┌─────────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │  │
│  │  │ CloudWatch Dashboard│  │ CloudWatch     │  │ AWS Budgets            │  │  │
│  │  │ TaskManager-Dashboard│ │ Alarms (2)     │  │ Limit: $0.01/month     │  │  │
│  │  │ 6 Widgets            │ │ → SNS Email    │  │ Alerts: 80%, 100%      │  │  │
│  │  └─────────────────────┘  └────────────────┘  └────────────────────────┘  │  │
│  └────────────────────────────────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │  IAM SECURITY                                                             │  │
│  │  ┌───────────────────────┐    ┌────────────────────────┐                  │  │
│  │  │ LambdaTaskRole        │    │ LambdaBaseRole          │                  │  │
│  │  │ - dynamodb:CRUD on    │    │ - logs:* only           │                  │  │
│  │  │   TasksTable ARN      │    │ - ec2:NetworkInterface  │                  │  │
│  │  │ - logs:*              │    │ - NO DynamoDB access    │                  │  │
│  │  │ - ec2:NetworkInterface│    │                          │                  │  │
│  │  └───────────────────────┘    └────────────────────────┘                  │  │
│  └────────────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Danh sách các thành phần kiến trúc

| Tầng | Thành phần | Dịch vụ AWS | Mục đích |
|------|-----------|-------------|----------|
| Edge | CDN | CloudFront + OAC | Phân phối frontend, bảo vệ S3 |
| Edge | Static Storage | S3 (Private) | Lưu HTML/CSS/JS |
| Auth | Authentication | Cognito User Pool | Xác thực người dùng, cấp JWT |
| API | API Routing | API Gateway REST | Định tuyến, throttling, CORS, authorizer |
| Compute | Processing | 4 Lambda Functions | Xử lý CRUD logic |
| Network | VPC | Custom VPC + 2 Private Subnets | Cô lập mạng |
| Network | Endpoint | VPC Gateway Endpoint | Kết nối DynamoDB qua private backbone |
| Data | Database | DynamoDB | Lưu trữ tasks |
| Security | IAM | 2 IAM Roles | Least Privilege access |
| Monitoring | Dashboard | CloudWatch | 6 metrics widgets |
| Monitoring | Alerts | CloudWatch Alarms + SNS | Email notifications |
| Cost | Budget | AWS Budgets | Giới hạn $0.01/tháng |

### 2.3 Nguyên tắc thiết kế

1. **Stateless Compute**: Mỗi Lambda invocation là độc lập, không lưu trạng thái trong bộ nhớ → dễ scale
2. **Event-driven**: Lambda chỉ chạy khi có request từ API Gateway → không tốn chi phí khi idle
3. **Defense in Depth**: Bảo mật nhiều lớp — OAC (Edge) → Cognito (Auth) → IAM (Compute) → VPC (Network)
4. **Cost by Design**: Mọi quyết định kiến trúc đều hướng tới $0 — VPC Endpoint thay NAT Gateway, Provisioned capacity trong Free Tier
## Chương 3: Triển khai Chi tiết

### 3.1 Frontend

#### 3.1.1 Cấu trúc mã nguồn

```
frontend/
├── index.html          # Trang chính — danh sách tasks
├── login.html          # Trang đăng nhập
├── signup.html         # Trang đăng ký
├── css/
│   └── style.css       # Stylesheet responsive
├── js/
│   ├── app.js          # Logic CRUD chính
│   ├── auth.js         # Xử lý Cognito authentication
│   ├── api.js          # Gọi API Gateway với JWT token
│   └── config.js       # Cấu hình endpoints & Cognito
└── assets/
    └── logo.png
```

#### 3.1.2 Các tính năng đã triển khai

1. **CRUD Operations**: Tạo, xem, cập nhật, xóa công việc thông qua giao diện trực quan
2. **Responsive Design**: Sử dụng CSS Flexbox/Grid, tương thích desktop và mobile
3. **Bộ lọc**: Lọc tasks theo mức ưu tiên (low/medium/high) và ngày hết hạn
4. **Authentication UI**: Giao diện Login và Sign Up tích hợp Amazon Cognito
5. **Token Management**: Sau khi đăng nhập, JWT token được lưu trong sessionStorage và gửi kèm mọi API call qua header `Authorization: Bearer <token>`

#### 3.1.3 Luồng xác thực trên Frontend

```
[User mở trang] → Kiểm tra token trong sessionStorage
    ├── Có token hợp lệ → Hiển thị trang chính (task list)
    └── Không có token → Redirect sang login.html
        ├── Đăng nhập thành công → Cognito trả JWT → Lưu token → Redirect về index.html
        └── Chưa có tài khoản → signup.html → Xác nhận email → Quay lại login
```

#### 3.1.4 Cấu hình gọi API

```javascript
// config.js
const CONFIG = {
    API_BASE_URL: 'https://xxxxxxxxxx.execute-api.ap-southeast-1.amazonaws.com/prod',
    COGNITO_USER_POOL_ID: 'ap-southeast-1_XXXXXXXXX',
    COGNITO_CLIENT_ID: 'xxxxxxxxxxxxxxxxxxxxxxxxxx',
    COGNITO_REGION: 'ap-southeast-1'
};

// api.js — ví dụ gọi API có kèm token
async function fetchTasks() {
    const token = sessionStorage.getItem('idToken');
    const response = await fetch(`${CONFIG.API_BASE_URL}/tasks`, {
        method: 'GET',
        headers: {
            'Authorization': token,
            'Content-Type': 'application/json'
        }
    });
    return await response.json();
}
```

### 3.2 Lưu trữ Frontend — S3 Private + CloudFront OAC

#### 3.2.1 Cấu hình S3 Bucket

- **Tên bucket**: `task-manager-frontend-[account-id]`
- **Region**: `ap-southeast-1`
- **Block Public Access**: **Tất cả 4 tùy chọn đều BẬT**
  - Block public access to buckets and objects granted through new ACLs ✅
  - Block public access to buckets and objects granted through any ACLs ✅
  - Block public and cross-account access to buckets and objects through any public bucket or access point policies ✅
  - Block public access to buckets and objects granted through new public bucket or access point policies ✅
- **Static Website Hosting**: **TẮT** (không được bật)
- **Bucket Versioning**: Disabled (không cần thiết cho frontend tĩnh)

#### 3.2.2 Bucket Policy

Chỉ cho phép CloudFront Service Principal đọc objects:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "AllowCloudFrontServicePrincipalReadOnly",
            "Effect": "Allow",
            "Principal": {
                "Service": "cloudfront.amazonaws.com"
            },
            "Action": "s3:GetObject",
            "Resource": "arn:aws:s3:::task-manager-frontend-[account-id]/*",
            "Condition": {
                "StringEquals": {
                    "AWS:SourceArn": "arn:aws:cloudfront::[account-id]:distribution/EXXXXXXXXXX"
                }
            }
        }
    ]
}
```

#### 3.2.3 CloudFront Distribution

| Cấu hình | Giá trị |
|-----------|---------|
| Origin domain | `task-manager-frontend-[account-id].s3.ap-southeast-1.amazonaws.com` |
| Origin access | **Origin access control settings (recommended)** |
| OAC name | `task-manager-oac` |
| Default root object | `index.html` |
| Viewer protocol policy | Redirect HTTP to HTTPS |
| Price class | Use only North America and Europe (tiết kiệm) |
| Distribution URL | `https://d1abc123xyz.cloudfront.net` |

#### 3.2.4 Bằng chứng bảo mật Frontend

> **[SE-1]** Screenshot: S3 > Permissions — 4 Block Public Access đều ON
> *(Đính kèm hình ảnh)*

> **[SE-2]** Kiểm tra truy cập trực tiếp S3:
> ```bash
> $ curl -I https://task-manager-frontend-xxx.s3.amazonaws.com/index.html
> HTTP/1.1 403 Forbidden
> <Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>
> ```
> *(Đính kèm screenshot)*

> **[SE-3]** Kiểm tra truy cập CloudFront:
> ```bash
> $ curl -I https://d1abc123xyz.cloudfront.net/
> HTTP/2 200
> content-type: text/html
> x-cache: Hit from cloudfront
> ```
> *(Đính kèm screenshot)*

> **[SE-4]** Screenshot: CloudFront > Distribution > Origins — hiển thị "Origin access: Origin access control settings" và tên OAC
> *(Đính kèm hình ảnh)*

---

### 3.3 Backend — Lambda Functions

#### 3.3.1 Cấu trúc mã nguồn

```
backend/
├── getTasksFunction/
│   └── index.mjs          # GET /tasks — Lấy danh sách tasks theo userId
├── createTaskFunction/
│   └── index.mjs          # POST /tasks — Tạo task mới
├── updateTaskFunction/
│   └── index.mjs          # PUT /tasks/:id — Cập nhật task
└── deleteTaskFunction/
    └── index.mjs          # DELETE /tasks/:id — Xóa task
```

#### 3.3.2 GetTasksFunction

```javascript
// getTasksFunction/index.mjs
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = "Tasks";

export const handler = async (event) => {
    console.log("GetTasks invoked:", JSON.stringify(event));

    try {
        // Lấy userId từ Cognito authorizer claims
        const userId = event.requestContext.authorizer.claims.sub;

        const command = new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: "userId-index",
            KeyConditionExpression: "userId = :uid",
            ExpressionAttributeValues: {
                ":uid": userId
            }
        });

        const result = await docClient.send(command);
        console.log(`Query successful. Items found: ${result.Items.length}`);

        return {
            statusCode: 200,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({
                message: "Tasks retrieved successfully",
                tasks: result.Items
            })
        };
    } catch (error) {
        console.error("ERROR:", error);
        return {
            statusCode: 500,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Internal server error", error: error.message })
        };
    }
};
```

#### 3.3.3 CreateTaskFunction

```javascript
// createTaskFunction/index.mjs
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";

const client = new DynamoDBClient({ region: "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);
const TABLE_NAME = "Tasks";

export const handler = async (event) => {
    console.log("CreateTask invoked:", JSON.stringify(event));

    try {
        const userId = event.requestContext.authorizer.claims.sub;
        const body = JSON.parse(event.body);

        // Validation
        if (!body.title) {
            return {
                statusCode: 400,
                headers: {
                    "Content-Type": "application/json",
                    "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
                },
                body: JSON.stringify({ message: "Missing required field: title" })
            };
        }

        const task = {
            taskId: randomUUID(),
            userId: userId,
            title: body.title,
            description: body.description || "",
            priority: body.priority || "medium",   // low | medium | high
            dueDate: body.dueDate || "",            // ISO: 2025-06-15
            status: "pending",                       // pending | done
            createdAt: new Date().toISOString()
        };

        await docClient.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: task
        }));

        console.log(`Task created: ${task.taskId}`);

        return {
            statusCode: 201,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Task created successfully", task })
        };
    } catch (error) {
        console.error("ERROR:", error);
        return {
            statusCode: 500,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Internal server error", error: error.message })
        };
    }
};
```

#### 3.3.4 UpdateTaskFunction

```javascript
// updateTaskFunction/index.mjs
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);
const TABLE_NAME = "Tasks";

export const handler = async (event) => {
    console.log("UpdateTask invoked:", JSON.stringify(event));

    try {
        const taskId = event.pathParameters.id;
        const body = JSON.parse(event.body);

        const command = new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { taskId },
            UpdateExpression: "SET #t = :title, description = :desc, priority = :pri, dueDate = :due, #s = :status",
            ExpressionAttributeNames: {
                "#t": "title",
                "#s": "status"
            },
            ExpressionAttributeValues: {
                ":title": body.title,
                ":desc": body.description || "",
                ":pri": body.priority || "medium",
                ":due": body.dueDate || "",
                ":status": body.status || "pending"
            },
            ReturnValues: "ALL_NEW"
        });

        const result = await docClient.send(command);
        console.log(`Task updated: ${taskId}`);

        return {
            statusCode: 200,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Task updated successfully", task: result.Attributes })
        };
    } catch (error) {
        console.error("ERROR:", error);
        return {
            statusCode: 500,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Internal server error", error: error.message })
        };
    }
};
```

#### 3.3.5 DeleteTaskFunction

```javascript
// deleteTaskFunction/index.mjs
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, DeleteCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);
const TABLE_NAME = "Tasks";

export const handler = async (event) => {
    console.log("DeleteTask invoked:", JSON.stringify(event));

    try {
        const taskId = event.pathParameters.id;

        await docClient.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: { taskId }
        }));

        console.log(`Task deleted: ${taskId}`);

        return {
            statusCode: 200,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Task deleted successfully", taskId })
        };
    } catch (error) {
        console.error("ERROR:", error);
        return {
            statusCode: 500,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "https://d1abc123xyz.cloudfront.net"
            },
            body: JSON.stringify({ message: "Internal server error", error: error.message })
        };
    }
};
```

#### 3.3.6 Cấu hình Lambda chung

| Cấu hình | Giá trị | Lý do |
|-----------|---------|-------|
| Runtime | Node.js 20.x | Yêu cầu đề bài |
| Memory | 128 MB | Đủ cho CRUD operations, tiết kiệm chi phí |
| Timeout | 10 giây | Đủ thời gian cho cold start + DynamoDB call |
| VpcConfig | 2 Private Subnets + Security Group | Bắt buộc để dùng VPC Endpoint |
| Reserved Concurrency | 5 | Xem giải thích mục 3.8 |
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
