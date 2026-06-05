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
