# Backend Documentation

## 1. Tổng quan

Backend gồm **4 AWS Lambda Functions** riêng biệt, mỗi function xử lý 1 endpoint CRUD. Tất cả đều viết bằng **Node.js 20.x** (ES Modules — `.mjs`), sử dụng **AWS SDK v3** cho DynamoDB.

### Cấu trúc thư mục

```
backend/
├── getTasksFunction/
│   └── index.mjs          # GET /tasks
├── createTaskFunction/
│   └── index.mjs          # POST /tasks
├── updateTaskFunction/
│   └── index.mjs          # PUT /tasks/:id
└── deleteTaskFunction/
    └── index.mjs          # DELETE /tasks/:id
```

### Cấu hình chung

| Config | Giá trị | Ghi chú |
|--------|---------|---------|
| Runtime | Node.js 20.x | AWS SDK v3 có sẵn trong runtime |
| Handler | `index.handler` | ES Module export |
| Memory | 128 MB | Đủ cho CRUD, tiết kiệm chi phí |
| Timeout | 10 giây | Đủ cho cold start + DynamoDB call |
| Region | `ap-southeast-1` | Singapore |

### Environment Variables

| Variable | Giá trị | Bắt buộc |
|----------|---------|----------|
| `TABLE_NAME` | `Tasks` | ✅ Tên bảng DynamoDB |
| `ALLOWED_ORIGIN` | `https://d1xxx.cloudfront.net` | ✅ CloudFront domain cho CORS |
| `AWS_REGION` | `ap-southeast-1` | Tự động có |

---

## 2. API Specification

### Base URL
```
https://{api-id}.execute-api.ap-southeast-1.amazonaws.com/prod
```

### Authentication
Tất cả endpoints yêu cầu Cognito JWT token trong header:
```
Authorization: {idToken}
```

Request không có token → `401 Unauthorized` (do API Gateway Cognito Authorizer).

### Endpoints

---

### 2.1 GET /tasks — Lấy danh sách công việc

**Lambda:** `GetTasksFunction`

**Request:**
```http
GET /tasks HTTP/1.1
Authorization: eyJraWQiOi...
```

**Response (200):**
```json
{
    "message": "Tasks retrieved successfully",
    "tasks": [
        {
            "taskId": "550e8400-e29b-41d4-a716-446655440000",
            "userId": "cognito-sub-id",
            "title": "Hoàn thành báo cáo",
            "description": "Báo cáo đồ án Cloud Computing",
            "priority": "high",
            "dueDate": "2025-06-20",
            "status": "pending",
            "createdAt": "2025-06-10T08:30:00.000Z"
        }
    ]
}
```

**Logic chi tiết:**
1. Lấy `userId` từ `event.requestContext.authorizer.claims.sub`
2. Query DynamoDB GSI `userId-index` với `KeyConditionExpression: "userId = :uid"`
3. Trả về tất cả tasks của user hiện tại

**Lưu ý:** Sử dụng `QueryCommand` trên GSI — **không** dùng `ScanCommand`. Scan sẽ quét toàn bộ bảng → tốn RCU, chậm khi bảng lớn.

---

### 2.2 POST /tasks — Tạo công việc mới

**Lambda:** `CreateTaskFunction`

**Request:**
```http
POST /tasks HTTP/1.1
Authorization: eyJraWQiOi...
Content-Type: application/json

{
    "title": "Hoàn thành báo cáo",       // ✅ Bắt buộc
    "description": "Chi tiết...",          // Tùy chọn, mặc định ""
    "priority": "high",                    // Tùy chọn, mặc định "medium"
    "dueDate": "2025-06-20"               // Tùy chọn, mặc định ""
}
```

**Response (201):**
```json
{
    "message": "Task created successfully",
    "task": {
        "taskId": "550e8400-e29b-41d4-a716-446655440000",
        "userId": "cognito-sub-id",
        "title": "Hoàn thành báo cáo",
        "description": "Chi tiết...",
        "priority": "high",
        "dueDate": "2025-06-20",
        "status": "pending",
        "createdAt": "2025-06-10T08:30:00.000Z"
    }
}
```

**Validation:**

| Field | Rule | Error |
|-------|------|-------|
| `title` | Bắt buộc, không rỗng | 400: "Missing required field: title" |
| `priority` | Phải là `low`, `medium`, hoặc `high` | 400: "Invalid priority..." |
| `body` | Phải là JSON hợp lệ | 400: "Invalid JSON in request body" |

**Logic chi tiết:**
1. Parse body → validate title + priority
2. Tạo `taskId` = `crypto.randomUUID()` (UUID v4)
3. Set `userId` từ Cognito claims, `status` = "pending", `createdAt` = ISO timestamp
4. `PutCommand` vào DynamoDB

---

### 2.3 PUT /tasks/:id — Cập nhật công việc

**Lambda:** `UpdateTaskFunction`

**Request:**
```http
PUT /tasks/550e8400-e29b-41d4-a716-446655440000 HTTP/1.1
Authorization: eyJraWQiOi...
Content-Type: application/json

{
    "title": "Tiêu đề mới",
    "description": "Mô tả mới",
    "priority": "medium",
    "dueDate": "2025-06-25",
    "status": "done"
}
```

**Response (200):**
```json
{
    "message": "Task updated successfully",
    "task": { /* task object đã cập nhật */ }
}
```

**Validation:**

| Field | Rule | Error |
|-------|------|-------|
| Path `id` | Bắt buộc | 400: "Missing task ID in path" |
| `priority` | Nếu có: `low`/`medium`/`high` | 400: "Invalid priority..." |
| `status` | Nếu có: `pending`/`done` | 400: "Invalid status..." |
| Ownership | Task phải thuộc user hiện tại | 403: "Forbidden: you do not own this task" |
| Existence | Task phải tồn tại | 404: "Task not found" |

**Logic chi tiết:**
1. Lấy `taskId` từ `event.pathParameters.id`
2. `GetCommand` — kiểm tra task tồn tại
3. So sánh `existing.Item.userId` với `claims.sub` → 403 nếu không khớp
4. `UpdateCommand` — cập nhật các trường; giữ nguyên giá trị cũ nếu field không được gửi
5. `ReturnValues: "ALL_NEW"` — trả về task sau khi cập nhật

**Partial Update:** Nếu client chỉ gửi `{ "status": "done" }`, các trường khác giữ nguyên giá trị cũ (merge với `existing.Item`).

---

### 2.4 DELETE /tasks/:id — Xóa công việc

**Lambda:** `DeleteTaskFunction`

**Request:**
```http
DELETE /tasks/550e8400-e29b-41d4-a716-446655440000 HTTP/1.1
Authorization: eyJraWQiOi...
```

**Response (200):**
```json
{
    "message": "Task deleted successfully",
    "taskId": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Validation:**

| Check | Error |
|-------|-------|
| Task phải tồn tại | 404: "Task not found" |
| Task phải thuộc user | 403: "Forbidden: you do not own this task" |

**Logic chi tiết:**
1. `GetCommand` — kiểm tra tồn tại + ownership
2. `DeleteCommand` — xóa task

---

## 3. DynamoDB Schema

### Bảng `Tasks`

| Attribute | Type | Role | Mô tả |
|-----------|------|------|-------|
| `taskId` | String | **Partition Key** | UUID v4 — duy nhất cho mỗi task |
| `userId` | String | GSI PK | Cognito User Sub — ID người sở hữu |
| `title` | String | Attribute | Tiêu đề (bắt buộc, max 200 ký tự) |
| `description` | String | Attribute | Mô tả chi tiết (tùy chọn) |
| `priority` | String | Attribute | Enum: `low` / `medium` / `high` |
| `dueDate` | String | Attribute | ISO date: `2025-06-15` |
| `status` | String | Attribute | Enum: `pending` / `done` |
| `createdAt` | String | Attribute | ISO timestamp: `2025-06-10T08:30:00.000Z` |

### GSI `userId-index`

| Attribute | Role |
|-----------|------|
| `userId` | Partition Key |
| (none) | Sort Key |
| Projection | ALL |

**Mục đích:** Query tất cả tasks của một user mà không cần Scan toàn bộ bảng.

```
// Không có GSI → Scan O(n) toàn bộ bảng, filter sau
// Có GSI      → Query O(1) chỉ lấy đúng tasks của user
```

### Capacity

| Metric | Giá trị | Free Tier Limit |
|--------|---------|-----------------|
| Table RCU | 5 | 25 |
| Table WCU | 5 | 25 |
| GSI RCU | 5 | (chia sẻ với table) |
| GSI WCU | 5 | (chia sẻ với table) |

---

## 4. Error Handling

### HTTP Status Codes

| Code | Ý nghĩa | Khi nào |
|------|---------|---------|
| 200 | OK | GET, PUT, DELETE thành công |
| 201 | Created | POST thành công |
| 400 | Bad Request | Validation lỗi (thiếu title, priority sai, JSON sai) |
| 401 | Unauthorized | Không có token / token không hợp lệ (API Gateway trả) |
| 403 | Forbidden | User cố truy cập task của người khác |
| 404 | Not Found | Task ID không tồn tại |
| 500 | Internal Server Error | DynamoDB lỗi, runtime exception |

### Response Format

Tất cả responses đều có dạng JSON:

```json
// Thành công
{
    "message": "Human-readable message",
    "task": { ... },         // hoặc "tasks": [...]
}

// Lỗi
{
    "message": "Error description",
    "error": "Technical error detail"   // chỉ có khi 500
}
```

### CORS Headers

Mỗi response đều kèm CORS headers:

```
Content-Type: application/json
Access-Control-Allow-Origin: https://d1xxx.cloudfront.net
Access-Control-Allow-Headers: Content-Type,Authorization
Access-Control-Allow-Methods: GET,POST,PUT,DELETE,OPTIONS
```

**Lưu ý:** `ALLOWED_ORIGIN` được đọc từ environment variable — cập nhật khi deploy.

---

## 5. Security

### 5.1 Ownership Check

`UpdateTaskFunction` và `DeleteTaskFunction` đều thực hiện **ownership verification**:

```javascript
// 1. Lấy task hiện tại
const existing = await docClient.send(new GetCommand({ TableName, Key: { taskId } }));

// 2. So sánh userId
if (existing.Item.userId !== userId) {
    return { statusCode: 403, body: "Forbidden: you do not own this task" };
}
```

Điều này ngăn User A xóa/sửa task của User B — ngay cả khi User A có JWT hợp lệ.

### 5.2 Input Sanitization

- `title` và `description` được `.trim()` trước khi lưu
- `priority` được validate against whitelist `["low", "medium", "high"]`
- `status` được validate against whitelist `["pending", "done"]`
- Body phải parse được JSON → bắt `SyntaxError`

### 5.3 IAM Least Privilege

| Role | Lambda | DynamoDB Access |
|------|--------|-----------------|
| `LambdaTaskRole` | 4 CRUD functions | Chỉ `Tasks` table ARN + GSI ARN |
| `LambdaBaseRole` | Functions khác | Không có quyền DynamoDB |

---

## 6. Logging

Mỗi Lambda function log ra CloudWatch Logs (`/aws/lambda/{function-name}`):

```
// Entry point
console.log("GetTasks invoked:", JSON.stringify(event));

// Success
console.log(`Query successful. Items found: ${result.Items.length}`);

// Error
console.error("ERROR:", error);
```

**Ý nghĩa log fields trong REPORT:**

| Field | Ý nghĩa |
|-------|---------|
| Duration | Thời gian thực thi handler |
| Billed Duration | Thời gian tính tiền (làm tròn lên 1ms) |
| Memory Size | Memory allocated |
| Max Memory Used | Memory thực sự dùng |
| Init Duration | Thời gian cold start (chỉ xuất hiện lần đầu) |

---

## 7. Deploy Lambda

### Zip và upload

```bash
# Cho mỗi function
cd backend/getTasksFunction
zip -j getTasksFunction.zip index.mjs

# Upload qua AWS CLI
aws lambda create-function \
    --function-name GetTasksFunction \
    --runtime nodejs20.x \
    --handler index.handler \
    --role arn:aws:iam::{account-id}:role/LambdaTaskRole \
    --zip-file fileb://getTasksFunction.zip \
    --environment Variables="{TABLE_NAME=Tasks,ALLOWED_ORIGIN=https://d1xxx.cloudfront.net}" \
    --vpc-config SubnetIds=subnet-xxx,subnet-yyy,SecurityGroupIds=sg-zzz \
    --timeout 10 \
    --memory-size 128 \
    --region ap-southeast-1
```

### Cập nhật code

```bash
cd backend/getTasksFunction
zip -j getTasksFunction.zip index.mjs
aws lambda update-function-code \
    --function-name GetTasksFunction \
    --zip-file fileb://getTasksFunction.zip
```

> **Lưu ý:** Không cần `npm install` vì AWS SDK v3 đã có sẵn trong Node.js 20.x Lambda runtime. File `.mjs` là self-contained.
