# Deployment Guide — Hướng dẫn Triển khai AWS

Hướng dẫn từng bước triển khai Task Manager lên AWS, kèm cả lệnh AWS CLI.

> **Region:** `ap-southeast-1` (Singapore)
> **Thời gian ước tính:** 2-3 giờ

---

## Bước 1: Tạo Custom VPC + Networking

### 1.1 Tạo VPC

**Console:** VPC → Create VPC
```bash
aws ec2 create-vpc \
    --cidr-block 10.0.0.0/16 \
    --tag-specifications 'ResourceType=vpc,Tags=[{Key=Name,Value=TaskManager-VPC}]' \
    --region ap-southeast-1
```
Lưu lại `VpcId` (ví dụ: `vpc-0abc123`).

Bật DNS Hostnames:
```bash
aws ec2 modify-vpc-attribute --vpc-id vpc-0abc123 --enable-dns-hostnames
```

### 1.2 Tạo 2 Private Subnets

```bash
# Subnet AZ-1a
aws ec2 create-subnet \
    --vpc-id vpc-0abc123 \
    --cidr-block 10.0.1.0/24 \
    --availability-zone ap-southeast-1a \
    --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=TaskManager-Private-1}]'

# Subnet AZ-1b
aws ec2 create-subnet \
    --vpc-id vpc-0abc123 \
    --cidr-block 10.0.2.0/24 \
    --availability-zone ap-southeast-1b \
    --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=TaskManager-Private-2}]'
```
Lưu lại 2 `SubnetId` (ví dụ: `subnet-aaa`, `subnet-bbb`).

### 1.3 Tạo Route Table

```bash
aws ec2 create-route-table \
    --vpc-id vpc-0abc123 \
    --tag-specifications 'ResourceType=route-table,Tags=[{Key=Name,Value=TaskManager-Private-RT}]'
```
Lưu `RouteTableId` (ví dụ: `rtb-xxx`).

Associate với 2 subnets:
```bash
aws ec2 associate-route-table --route-table-id rtb-xxx --subnet-id subnet-aaa
aws ec2 associate-route-table --route-table-id rtb-xxx --subnet-id subnet-bbb
```

### 1.4 Tạo VPC Gateway Endpoint cho DynamoDB

```bash
aws ec2 create-vpc-endpoint \
    --vpc-id vpc-0abc123 \
    --service-name com.amazonaws.ap-southeast-1.dynamodb \
    --route-table-ids rtb-xxx \
    --vpc-endpoint-type Gateway \
    --tag-specifications 'ResourceType=vpc-endpoint,Tags=[{Key=Name,Value=TaskManager-DynamoDB-Endpoint}]'
```

Lệnh này tự động thêm route `pl-xxxxxx → vpce-xxxxxxxx` vào Route Table.

> ✅ **Chụp screenshot NE-1:** VPC → Endpoints → thấy Status: Available
> ✅ **Chụp screenshot NE-3:** Route Tables → thấy dòng pl-xxx → vpce-xxx

### 1.5 Tạo Security Group cho Lambda

```bash
aws ec2 create-security-group \
    --group-name TaskManager-Lambda-SG \
    --description "Security group for Lambda functions - DynamoDB access only" \
    --vpc-id vpc-0abc123
```
Lưu `GroupId` (ví dụ: `sg-zzz`).

Lấy DynamoDB Prefix List ID:
```bash
aws ec2 describe-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.ap-southeast-1.dynamodb
```
Lưu `PrefixListId` (ví dụ: `pl-xxxxxx`).

Xóa outbound rule mặc định (cho phép tất cả) và thêm rule chỉ cho DynamoDB:
```bash
# Xóa outbound mặc định
aws ec2 revoke-security-group-egress \
    --group-id sg-zzz \
    --ip-permissions '[{"IpProtocol":"-1","IpRanges":[{"CidrIp":"0.0.0.0/0"}]}]'

# Thêm outbound chỉ tới DynamoDB Prefix List
aws ec2 authorize-security-group-egress \
    --group-id sg-zzz \
    --ip-permissions '[{"IpProtocol":"tcp","FromPort":443,"ToPort":443,"PrefixListIds":[{"PrefixListId":"pl-xxxxxx"}]}]'
```

> ⚠️ **KHÔNG tạo NAT Gateway.** Kiểm tra: VPC → NAT Gateways → phải trống.
> ✅ **Chụp screenshot NE-4:** NAT Gateways danh sách trống.

---

## Bước 2: Tạo DynamoDB Table

```bash
aws dynamodb create-table \
    --table-name Tasks \
    --attribute-definitions \
        AttributeName=taskId,AttributeType=S \
        AttributeName=userId,AttributeType=S \
    --key-schema \
        AttributeName=taskId,KeyType=HASH \
    --global-secondary-indexes \
        '[{
            "IndexName": "userId-index",
            "KeySchema": [{"AttributeName":"userId","KeyType":"HASH"}],
            "Projection": {"ProjectionType":"ALL"},
            "ProvisionedThroughput": {"ReadCapacityUnits":5,"WriteCapacityUnits":5}
        }]' \
    --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 \
    --region ap-southeast-1
```

Lưu lại **Table ARN** (ví dụ: `arn:aws:dynamodb:ap-southeast-1:123456789:table/Tasks`).

---

## Bước 3: Tạo IAM Roles

### 3.1 Trust Policy (chung cho cả 2 roles)

Tạo file `trust-policy.json`:
```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Principal": { "Service": "lambda.amazonaws.com" },
            "Action": "sts:AssumeRole"
        }
    ]
}
```

### 3.2 LambdaTaskRole

```bash
# Tạo role
aws iam create-role \
    --role-name LambdaTaskRole \
    --assume-role-policy-document file://trust-policy.json

# Gắn inline policy
aws iam put-role-policy \
    --role-name LambdaTaskRole \
    --policy-name TaskManagerPolicy \
    --policy-document '{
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
                    "arn:aws:dynamodb:ap-southeast-1:ACCOUNT_ID:table/Tasks",
                    "arn:aws:dynamodb:ap-southeast-1:ACCOUNT_ID:table/Tasks/index/userId-index"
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
                "Resource": "arn:aws:logs:ap-southeast-1:ACCOUNT_ID:*"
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
    }'
```

> ⚠️ Thay `ACCOUNT_ID` bằng AWS Account ID thực.

### 3.3 LambdaBaseRole

```bash
aws iam create-role \
    --role-name LambdaBaseRole \
    --assume-role-policy-document file://trust-policy.json

aws iam put-role-policy \
    --role-name LambdaBaseRole \
    --policy-name BasePolicy \
    --policy-document '{
        "Version": "2012-10-17",
        "Statement": [
            {
                "Effect": "Allow",
                "Action": ["logs:CreateLogGroup","logs:CreateLogStream","logs:PutLogEvents"],
                "Resource": "arn:aws:logs:ap-southeast-1:ACCOUNT_ID:*"
            },
            {
                "Effect": "Allow",
                "Action": ["ec2:CreateNetworkInterface","ec2:DescribeNetworkInterfaces","ec2:DeleteNetworkInterface"],
                "Resource": "*"
            }
        ]
    }'
```

> ✅ **Chụp screenshot IM-1:** IAM → Roles → thấy 2 roles riêng biệt
> ✅ **Chụp screenshot IM-2:** Mở policy JSON → Resource là ARN cụ thể

---

## Bước 4: Deploy Lambda Functions

Chờ ~10 giây sau khi tạo IAM role để AWS propagate.

```bash
# Zip từng function
cd backend/getTasksFunction && zip -j getTasksFunction.zip index.mjs && cd ../..
cd backend/createTaskFunction && zip -j createTaskFunction.zip index.mjs && cd ../..
cd backend/updateTaskFunction && zip -j updateTaskFunction.zip index.mjs && cd ../..
cd backend/deleteTaskFunction && zip -j deleteTaskFunction.zip index.mjs && cd ../..
```

```bash
# Deploy GetTasksFunction
aws lambda create-function \
    --function-name GetTasksFunction \
    --runtime nodejs20.x \
    --handler index.handler \
    --role arn:aws:iam::ACCOUNT_ID:role/LambdaTaskRole \
    --zip-file fileb://backend/getTasksFunction/getTasksFunction.zip \
    --environment 'Variables={TABLE_NAME=Tasks,ALLOWED_ORIGIN=https://CLOUDFRONT_DOMAIN}' \
    --vpc-config SubnetIds=subnet-aaa,subnet-bbb,SecurityGroupIds=sg-zzz \
    --timeout 10 --memory-size 128 \
    --region ap-southeast-1
```

Lặp tương tự cho `CreateTaskFunction`, `UpdateTaskFunction`, `DeleteTaskFunction`.

Set Reserved Concurrency:
```bash
aws lambda put-function-concurrency \
    --function-name GetTasksFunction \
    --reserved-concurrent-executions 5
# Lặp cho 3 function còn lại
```

> ✅ **Chụp screenshot NE-2:** Lambda → Configuration → VPC → thấy Subnets + SG
> ✅ **Chụp screenshot IM-3:** Lambda → Configuration → Permissions → thấy Role name

---

## Bước 5: Tạo Cognito User Pool

```bash
# Tạo User Pool
aws cognito-idp create-user-pool \
    --pool-name TaskManager-UserPool \
    --auto-verified-attributes email \
    --username-attributes email \
    --policies 'PasswordPolicy={MinimumLength=8,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true,RequireSymbols=false}' \
    --region ap-southeast-1
```
Lưu `UserPoolId` (ví dụ: `ap-southeast-1_AbCdEfG`).

```bash
# Tạo App Client (không có secret, cho phép USER_PASSWORD_AUTH)
aws cognito-idp create-user-pool-client \
    --user-pool-id ap-southeast-1_AbCdEfG \
    --client-name TaskManager-WebClient \
    --no-generate-secret \
    --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH \
    --region ap-southeast-1
```
Lưu `ClientId`.

Tạo 2 user demo:
```bash
# User 1
aws cognito-idp admin-create-user \
    --user-pool-id ap-southeast-1_AbCdEfG \
    --username user1@example.com \
    --temporary-password TempPass123 \
    --user-attributes Name=email,Value=user1@example.com Name=email_verified,Value=true

# User 2
aws cognito-idp admin-create-user \
    --user-pool-id ap-southeast-1_AbCdEfG \
    --username user2@example.com \
    --temporary-password TempPass123 \
    --user-attributes Name=email,Value=user2@example.com Name=email_verified,Value=true
```

> ✅ **Chụp screenshot CO-1:** Cognito → User Pools → thấy Pool name + Pool ID

---

## Bước 6: Tạo API Gateway

### 6.1 Tạo REST API

```bash
aws apigateway create-rest-api \
    --name TaskManager-API \
    --endpoint-configuration types=REGIONAL \
    --region ap-southeast-1
```
Lưu `restApiId`.

### 6.2 Tạo Cognito Authorizer

```bash
aws apigateway create-authorizer \
    --rest-api-id REST_API_ID \
    --name CognitoAuthorizer \
    --type COGNITO_USER_POOLS \
    --provider-arns arn:aws:cognito-idp:ap-southeast-1:ACCOUNT_ID:userpool/POOL_ID \
    --identity-source method.request.header.Authorization
```

> ✅ **Chụp screenshot CO-2:** API Gateway → Authorizers

### 6.3 Tạo Resources và Methods

```bash
# Lấy root resource ID
ROOT_ID=$(aws apigateway get-resources --rest-api-id REST_API_ID --query 'items[?path==`/`].id' --output text)

# Tạo /tasks
TASKS_ID=$(aws apigateway create-resource --rest-api-id REST_API_ID --parent-id $ROOT_ID --path-part tasks --query 'id' --output text)

# Tạo /tasks/{id}
TASK_ID=$(aws apigateway create-resource --rest-api-id REST_API_ID --parent-id $TASKS_ID --path-part '{id}' --query 'id' --output text)
```

Tạo methods (ví dụ GET /tasks):
```bash
# Tạo method
aws apigateway put-method \
    --rest-api-id REST_API_ID \
    --resource-id $TASKS_ID \
    --http-method GET \
    --authorization-type COGNITO_USER_POOLS \
    --authorizer-id AUTH_ID

# Tích hợp Lambda
aws apigateway put-integration \
    --rest-api-id REST_API_ID \
    --resource-id $TASKS_ID \
    --http-method GET \
    --type AWS_PROXY \
    --integration-http-method POST \
    --uri arn:aws:apigateway:ap-southeast-1:lambda:path/2015-03-31/functions/arn:aws:lambda:ap-southeast-1:ACCOUNT_ID:function:GetTasksFunction/invocations
```

Lặp tương tự cho POST /tasks, PUT /tasks/{id}, DELETE /tasks/{id}.

**Bật CORS** (tạo OPTIONS method cho mỗi resource) — hoặc dùng Console: Actions → Enable CORS.

### 6.4 Deploy

```bash
aws apigateway create-deployment \
    --rest-api-id REST_API_ID \
    --stage-name prod
```

Cấu hình throttling:
```bash
aws apigateway update-stage \
    --rest-api-id REST_API_ID \
    --stage-name prod \
    --patch-operations \
        op=replace,path=/*/throttling/rateLimit,value=100 \
        op=replace,path=/*/throttling/burstLimit,value=50
```

> ✅ **Test CO-3:** `curl https://API_URL/prod/tasks` → 401 Unauthorized
> ✅ **Test CO-4:** `curl -H "Authorization: TOKEN" https://API_URL/prod/tasks` → 200

---

## Bước 7: Deploy Frontend

### 7.1 Tạo S3 Bucket

```bash
aws s3api create-bucket \
    --bucket task-manager-frontend-ACCOUNT_ID \
    --region ap-southeast-1 \
    --create-bucket-configuration LocationConstraint=ap-southeast-1

# Block ALL public access
aws s3api put-public-access-block \
    --bucket task-manager-frontend-ACCOUNT_ID \
    --public-access-block-configuration \
        BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

### 7.2 Cập nhật config.js

**⚠️ QUAN TRỌNG** — Sửa `frontend/js/config.js` trước khi upload:

```javascript
const CONFIG = {
    API_BASE_URL: "https://ACTUAL_API_ID.execute-api.ap-southeast-1.amazonaws.com/prod",
    COGNITO_REGION: "ap-southeast-1",
    COGNITO_USER_POOL_ID: "ap-southeast-1_ACTUAL_POOL_ID",
    COGNITO_CLIENT_ID: "ACTUAL_CLIENT_ID",
    CLOUDFRONT_DOMAIN: "https://ACTUAL_CF_DOMAIN.cloudfront.net"
};
```

### 7.3 Upload Frontend

```bash
aws s3 sync frontend/ s3://task-manager-frontend-ACCOUNT_ID/ --delete
```

### 7.4 Tạo CloudFront + OAC

Dùng Console (đơn giản hơn CLI):
1. CloudFront → Create Distribution
2. Origin domain: chọn S3 bucket
3. Origin access: **Origin access control settings (recommended)**
4. Create new OAC → tên: `task-manager-oac`
5. Default root object: `index.html`
6. Viewer protocol: Redirect HTTP to HTTPS
7. Create distribution

Copy bucket policy mà CloudFront gợi ý → dán vào S3 → Permissions → Bucket policy.

> ✅ **Chụp screenshot SE-1:** S3 → Permissions → Block Public Access = ON
> ✅ **Test SE-2:** `curl https://BUCKET.s3.amazonaws.com/index.html` → 403
> ✅ **Test SE-3:** Mở `https://CLOUDFRONT_DOMAIN.cloudfront.net` → 200
> ✅ **Chụp screenshot SE-4:** CloudFront → Distribution → Origins → OAC

### 7.5 Cập nhật Lambda ALLOWED_ORIGIN

```bash
aws lambda update-function-configuration \
    --function-name GetTasksFunction \
    --environment 'Variables={TABLE_NAME=Tasks,ALLOWED_ORIGIN=https://ACTUAL_CF_DOMAIN.cloudfront.net}'
# Lặp cho 3 function còn lại
```

### 7.6 Cập nhật API Gateway CORS

Trong API Gateway Console: mỗi method → Method Response → Response Headers → đặt `Access-Control-Allow-Origin` = CloudFront domain. Hoặc cập nhật trong Lambda response headers (đã tự động qua env var).

---

## Bước 8: Monitoring & Cost

### 8.1 CloudWatch Dashboard

```bash
aws cloudwatch put-dashboard \
    --dashboard-name TaskManager-Dashboard \
    --dashboard-body file://dashboard.json
```

Hoặc dùng Console: CloudWatch → Dashboards → Create → thêm 6 widgets.

### 8.2 CloudWatch Alarms

```bash
# Lambda Error Alarm
aws cloudwatch put-metric-alarm \
    --alarm-name Lambda-Error-Alarm \
    --metric-name Errors \
    --namespace AWS/Lambda \
    --statistic Sum \
    --period 300 \
    --threshold 10 \
    --comparison-operator GreaterThanThreshold \
    --evaluation-periods 1 \
    --alarm-actions arn:aws:sns:ap-southeast-1:ACCOUNT_ID:TaskManager-Alerts

# API 5xx Alarm
aws cloudwatch put-metric-alarm \
    --alarm-name API-5xx-Alarm \
    --metric-name 5XXError \
    --namespace AWS/ApiGateway \
    --statistic Sum \
    --period 300 \
    --threshold 5 \
    --comparison-operator GreaterThanThreshold \
    --evaluation-periods 1 \
    --alarm-actions arn:aws:sns:ap-southeast-1:ACCOUNT_ID:TaskManager-Alerts
```

### 8.3 SNS Topic

```bash
aws sns create-topic --name TaskManager-Alerts
aws sns subscribe \
    --topic-arn arn:aws:sns:ap-southeast-1:ACCOUNT_ID:TaskManager-Alerts \
    --protocol email \
    --notification-endpoint your@email.com
```
⚠️ Kiểm tra email → Confirm subscription.

### 8.4 AWS Budget

Console: AWS Budgets → Create budget → Cost budget → $0.01/month → Alerts at 80% và 100%.

---

## Checklist Sau Deploy

| # | Kiểm tra | Lệnh/URL | Expected |
|---|----------|----------|----------|
| 1 | S3 trực tiếp | `curl -I https://BUCKET.s3.amazonaws.com/index.html` | 403 |
| 2 | CloudFront | Mở `https://CF_DOMAIN.cloudfront.net` | 200 + trang login |
| 3 | API không token | `curl https://API_URL/prod/tasks` | 401 |
| 4 | API có token | `curl -H "Authorization: TOKEN" https://API_URL/prod/tasks` | 200 |
| 5 | NAT Gateway | VPC → NAT Gateways | Trống |
| 6 | VPC Endpoint | VPC → Endpoints | Available |
| 7 | Lambda VPC | Lambda → Config → VPC | 2 subnets + SG |
| 8 | CRUD | Tạo/xem/sửa/xóa task qua UI | Thành công |
| 9 | Dashboard | CloudWatch → Dashboards | 6 widgets có data |
| 10 | Budget | AWS Budgets | $0.01 configured |
