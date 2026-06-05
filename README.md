# Task Manager — Serverless Web Application

Ứng dụng web Quản lý Công việc xây dựng trên kiến trúc serverless AWS.

## 📁 Cấu trúc dự án

```
task-management-app/
├── frontend/                    # Frontend (upload lên S3)
│   ├── index.html               # Trang chính — danh sách tasks
│   ├── login.html               # Trang đăng nhập
│   ├── signup.html              # Trang đăng ký
│   ├── confirm.html             # Trang xác nhận email
│   ├── css/
│   │   └── style.css            # Stylesheet
│   └── js/
│       ├── config.js            # ⚠️ Cấu hình API/Cognito — CẦN CẬP NHẬT
│       ├── auth.js              # Xác thực Cognito
│       ├── api.js               # Gọi API Gateway
│       └── app.js               # Logic CRUD chính
├── backend/                     # Lambda Functions
│   ├── getTasksFunction/
│   │   └── index.mjs            # GET /tasks
│   ├── createTaskFunction/
│   │   └── index.mjs            # POST /tasks
│   ├── updateTaskFunction/
│   │   └── index.mjs            # PUT /tasks/:id
│   └── deleteTaskFunction/
│       └── index.mjs            # DELETE /tasks/:id
├── report/                      # Báo cáo đồ án
└── requirements.md              # Yêu cầu đồ án
```

## 🚀 Hướng dẫn chạy Local

### Frontend
```bash
cd frontend
# Dùng bất kỳ static server nào
python3 -m http.server 8080
# hoặc
npx serve .
# Mở http://localhost:8080
```

### Backend (test local với DynamoDB Local)
1. Cài [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.html)
2. Chạy: `java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -sharedDb`
3. Tạo bảng local:
```bash
aws dynamodb create-table \
    --table-name Tasks \
    --attribute-definitions \
        AttributeName=taskId,AttributeType=S \
        AttributeName=userId,AttributeType=S \
    --key-schema AttributeName=taskId,KeyType=HASH \
    --global-secondary-indexes \
        '[{"IndexName":"userId-index","KeySchema":[{"AttributeName":"userId","KeyType":"HASH"}],"Projection":{"ProjectionType":"ALL"},"ProvisionedThroughput":{"ReadCapacityUnits":5,"WriteCapacityUnits":5}}]' \
    --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 \
    --endpoint-url http://localhost:8000
```

## ☁️ Hướng dẫn Deploy lên AWS

### Bước 1: Tạo hạ tầng mạng
1. Tạo Custom VPC — CIDR: `10.0.0.0/16`
2. Tạo 2 Private Subnets: `10.0.1.0/24` (AZ-1a), `10.0.2.0/24` (AZ-1b)
3. Tạo VPC Gateway Endpoint cho DynamoDB
4. Tạo Security Group: outbound port 443 → DynamoDB Prefix List only
5. **KHÔNG tạo NAT Gateway**

### Bước 2: Tạo DynamoDB Table
- Tên: `Tasks`, PK: `taskId` (String)
- GSI: `userId-index` (PK: `userId`, Projection: ALL)
- Capacity: 5 RCU / 5 WCU (Provisioned — Free Tier)

### Bước 3: Tạo IAM Roles
- `LambdaTaskRole`: dynamodb CRUD trên ARN Tasks table + logs + ec2:NetworkInterface
- `LambdaBaseRole`: logs + ec2:NetworkInterface only

### Bước 4: Deploy Lambda Functions
Cho mỗi function trong `backend/`:
1. Zip file `index.mjs`
2. Tạo Lambda function (Node.js 20.x)
3. Gắn IAM Role tương ứng
4. Cấu hình VpcConfig (2 subnets + security group)
5. Thiết lập Environment Variables:
   - `TABLE_NAME=Tasks`
   - `ALLOWED_ORIGIN=https://<cloudfront-domain>`

### Bước 5: Tạo Cognito User Pool
1. Tạo User Pool: `TaskManager-UserPool`
2. Tạo App Client (no secret, cho phép USER_PASSWORD_AUTH)
3. Cấu hình email verification

### Bước 6: Tạo API Gateway
1. Tạo REST API: `TaskManager-API`
2. Tạo Cognito Authorizer
3. Tạo resources: `/tasks`, `/tasks/{id}`
4. Gắn methods (GET, POST, PUT, DELETE) → Lambda tương ứng
5. Bật CORS: Origin = CloudFront domain
6. Cấu hình throttling: Rate 100, Burst 50
7. Deploy stage: `prod`

### Bước 7: Deploy Frontend
1. Tạo S3 bucket (Block ALL Public Access)
2. Cập nhật `frontend/js/config.js` với API Gateway URL, Cognito IDs
3. Upload toàn bộ `frontend/` lên S3
4. Tạo CloudFront distribution + OAC
5. Cấu hình S3 Bucket Policy cho CloudFront

### Bước 8: Monitoring
1. Tạo CloudWatch Dashboard: `TaskManager-Dashboard` (6 widgets)
2. Tạo 2 CloudWatch Alarms + SNS email
3. Tạo AWS Budget: $0.01/tháng

## ⚠️ Lưu ý quan trọng

- **CẬP NHẬT `config.js`** trước khi upload lên S3 — thay tất cả placeholder bằng giá trị thực
- **KHÔNG tạo NAT Gateway** — vi phạm = 0 điểm
- **Lambda phải có VpcConfig** — nếu thiếu, Lambda chạy ngoài VPC
- **CORS Origin KHÔNG dùng `*`** — phải dùng CloudFront domain cụ thể
- Mỗi Lambda function có **IAM Role riêng** — không dùng chung
- Environment variable `ALLOWED_ORIGIN` trên Lambda phải khớp CloudFront domain

## 📋 Dịch vụ AWS sử dụng (Free Tier)

| Dịch vụ | Free Tier |
|---------|-----------|
| S3 | 5 GB, 20K GET/tháng |
| CloudFront | 1 TB/tháng (12 tháng đầu) |
| API Gateway | 1M calls/tháng (12 tháng đầu) |
| Lambda | 1M requests + 400K GB-s/tháng |
| DynamoDB | 25 GB + 25 RCU/WCU (vĩnh viễn) |
| Cognito | 50K MAU |
| VPC + Endpoint | Miễn phí |
