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
