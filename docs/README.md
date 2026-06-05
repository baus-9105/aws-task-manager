# 📚 Documentation — Task Manager Serverless

Tài liệu kỹ thuật cho dự án Task Manager Serverless trên AWS.

## Mục lục

| # | Tài liệu | Mô tả |
|---|----------|-------|
| 1 | [frontend.md](frontend.md) | Kiến trúc Frontend, cấu trúc file, Auth flow, API integration |
| 2 | [backend.md](backend.md) | 4 Lambda Functions — API spec, schema, validation, error handling |
| 3 | [deployment.md](deployment.md) | Hướng dẫn triển khai từng bước lên AWS (Console + CLI) |
| 4 | [architecture.md](architecture.md) | Giải thích kiến trúc, luồng request, VPC Endpoint, security layers |

## Quick Links

- **Frontend config cần cập nhật:** [`frontend/js/config.js`](../frontend/js/config.js)
- **Lambda env vars cần set:** `TABLE_NAME`, `ALLOWED_ORIGIN`
- **Region:** `ap-southeast-1` (Singapore)
- **DynamoDB Table:** `Tasks` (PK: `taskId`, GSI: `userId-index`)
