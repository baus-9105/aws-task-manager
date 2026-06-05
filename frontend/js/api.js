// ============================================================
// api.js — Gọi API Gateway với JWT token
// Tất cả requests đều kèm Authorization header
// ============================================================

const API = (() => {
    // Helper: gọi API với JWT token
    async function request(method, path, body = null) {
        const token = Auth.getIdToken();

        if (!token) {
            throw new Error("No authentication token. Please login.");
        }

        const options = {
            method,
            headers: {
                "Content-Type": "application/json",
                "Authorization": token
            }
        };

        if (body) {
            options.body = JSON.stringify(body);
        }

        const url = `${CONFIG.API_BASE_URL}${path}`;
        console.log(`API ${method} ${url}`);

        const response = await fetch(url, options);

        // Handle 401 — token hết hạn
        if (response.status === 401) {
            Auth.signOut();
            throw new Error("Session expired. Please login again.");
        }

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || `API Error: ${response.status}`);
        }

        return data;
    }

    // ── CRUD Operations ──

    // GET /tasks — Lấy danh sách tasks
    async function getTasks() {
        return await request("GET", "/tasks");
    }

    // POST /tasks — Tạo task mới
    async function createTask(taskData) {
        return await request("POST", "/tasks", taskData);
    }

    // PUT /tasks/:id — Cập nhật task
    async function updateTask(taskId, taskData) {
        return await request("PUT", `/tasks/${taskId}`, taskData);
    }

    // DELETE /tasks/:id — Xóa task
    async function deleteTask(taskId) {
        return await request("DELETE", `/tasks/${taskId}`);
    }

    return {
        getTasks,
        createTask,
        updateTask,
        deleteTask
    };
})();
