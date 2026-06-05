// ============================================================
// auth.js — Xác thực với Amazon Cognito (Vanilla JS)
// Sử dụng Cognito InitiateAuth API qua fetch
// ============================================================

const Auth = (() => {
    // ── Token Storage ──
    function saveTokens(authResult) {
        sessionStorage.setItem("idToken", authResult.IdToken);
        sessionStorage.setItem("accessToken", authResult.AccessToken);
        sessionStorage.setItem("refreshToken", authResult.RefreshToken);
    }

    function getIdToken() {
        return sessionStorage.getItem("idToken");
    }

    function getAccessToken() {
        return sessionStorage.getItem("accessToken");
    }

    function clearTokens() {
        sessionStorage.removeItem("idToken");
        sessionStorage.removeItem("accessToken");
        sessionStorage.removeItem("refreshToken");
    }

    function isLoggedIn() {
        const token = getIdToken();
        if (!token) return false;

        // Kiểm tra token hết hạn (JWT decode payload)
        try {
            const payload = JSON.parse(atob(token.split(".")[1]));
            return payload.exp * 1000 > Date.now();
        } catch {
            return false;
        }
    }

    function getUserEmail() {
        const token = getIdToken();
        if (!token) return null;
        try {
            const payload = JSON.parse(atob(token.split(".")[1]));
            return payload.email || payload["cognito:username"] || "User";
        } catch {
            return null;
        }
    }

    function getUserSub() {
        const token = getIdToken();
        if (!token) return null;
        try {
            const payload = JSON.parse(atob(token.split(".")[1]));
            return payload.sub;
        } catch {
            return null;
        }
    }

    // ── Cognito API Calls ──

    // Helper: gọi Cognito API
    async function cognitoFetch(action, payload) {
        const response = await fetch(CONFIG.COGNITO_ENDPOINT, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-amz-json-1.1",
                "X-Amz-Target": `AWSCognitoIdentityProviderService.${action}`
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
            const errorType = data.__type?.split("#").pop() || "UnknownError";
            const errorMessage = data.message || data.Message || "An error occurred";
            throw new Error(`${errorType}: ${errorMessage}`);
        }

        return data;
    }

    // Đăng ký tài khoản mới
    async function signUp(email, password) {
        const result = await cognitoFetch("SignUp", {
            ClientId: CONFIG.COGNITO_CLIENT_ID,
            Username: email,
            Password: password,
            UserAttributes: [
                { Name: "email", Value: email }
            ]
        });
        return result;
    }

    // Xác nhận tài khoản (verification code từ email)
    async function confirmSignUp(email, code) {
        const result = await cognitoFetch("ConfirmSignUp", {
            ClientId: CONFIG.COGNITO_CLIENT_ID,
            Username: email,
            ConfirmationCode: code
        });
        return result;
    }

    // Đăng nhập
    async function signIn(email, password) {
        const result = await cognitoFetch("InitiateAuth", {
            AuthFlow: "USER_PASSWORD_AUTH",
            ClientId: CONFIG.COGNITO_CLIENT_ID,
            AuthParameters: {
                USERNAME: email,
                PASSWORD: password
            }
        });

        if (result.AuthenticationResult) {
            saveTokens(result.AuthenticationResult);
        }

        return result;
    }

    // Đăng xuất
    function signOut() {
        clearTokens();
        window.location.href = "login.html";
    }

    // Bảo vệ trang — redirect nếu chưa đăng nhập
    function requireAuth() {
        if (!isLoggedIn()) {
            window.location.href = "login.html";
            return false;
        }
        return true;
    }

    // Redirect nếu đã đăng nhập (cho trang login/signup)
    function redirectIfLoggedIn() {
        if (isLoggedIn()) {
            window.location.href = "index.html";
        }
    }

    // Gửi lại mã xác nhận
    async function resendConfirmationCode(email) {
        const result = await cognitoFetch("ResendConfirmationCode", {
            ClientId: CONFIG.COGNITO_CLIENT_ID,
            Username: email
        });
        return result;
    }

    return {
        signUp,
        confirmSignUp,
        signIn,
        signOut,
        isLoggedIn,
        requireAuth,
        redirectIfLoggedIn,
        getIdToken,
        getAccessToken,
        getUserEmail,
        getUserSub,
        resendConfirmationCode
    };
})();
