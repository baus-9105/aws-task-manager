// ============================================================
// config.js — Cấu hình ứng dụng
// ============================================================
// ⚠️ CẬP NHẬT CÁC GIÁ TRỊ NÀY SAU KHI DEPLOY LÊN AWS
// ============================================================

const CONFIG = {
    // API Gateway endpoint (REST API — stage: prod)
    API_BASE_URL: "https://YOUR_API_GATEWAY_ID.execute-api.ap-southeast-1.amazonaws.com/prod",

    // Amazon Cognito
    COGNITO_REGION: "ap-southeast-1",
    COGNITO_USER_POOL_ID: "ap-southeast-1_XXXXXXXXX",
    COGNITO_CLIENT_ID: "YOUR_COGNITO_APP_CLIENT_ID",

    // CloudFront domain (dùng cho CORS verification)
    CLOUDFRONT_DOMAIN: "https://YOUR_CLOUDFRONT_DISTRIBUTION.cloudfront.net"
};

// Cognito endpoints (tự tạo từ config)
CONFIG.COGNITO_ENDPOINT = `https://cognito-idp.${CONFIG.COGNITO_REGION}.amazonaws.com/`;

// Không cho phép thay đổi sau khi load
Object.freeze(CONFIG);
