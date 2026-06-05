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
