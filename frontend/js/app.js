// ============================================================
// app.js — Logic chính: CRUD tasks, filters, UI rendering
// ============================================================

const App = (() => {
    let allTasks = [];
    let editingTaskId = null;

    // ── DOM Elements ──
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ── Toast Notifications ──
    function showToast(message, type = "info") {
        const container = $(".toast-container") || createToastContainer();
        const toast = document.createElement("div");
        toast.className = `toast toast--${type}`;

        const icons = { success: "✓", error: "✕", info: "ℹ" };
        toast.innerHTML = `<span>${icons[type] || "ℹ"}</span><span>${message}</span>`;

        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = "slideOut 0.3s ease forwards";
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }

    function createToastContainer() {
        const c = document.createElement("div");
        c.className = "toast-container";
        document.body.appendChild(c);
        return c;
    }

    // ── Initialize ──
    async function init() {
        if (!Auth.requireAuth()) return;

        renderHeader();
        setupEventListeners();
        await loadTasks();
    }

    function renderHeader() {
        const emailEl = $(".header__email");
        if (emailEl) {
            emailEl.textContent = Auth.getUserEmail() || "User";
        }
    }

    function setupEventListeners() {
        // Nút tạo task mới
        const addBtn = $("#btn-add-task");
        if (addBtn) addBtn.addEventListener("click", () => openModal());

        // Nút đăng xuất
        const logoutBtn = $("#btn-logout");
        if (logoutBtn) logoutBtn.addEventListener("click", () => Auth.signOut());

        // Modal close
        const modalOverlay = $("#task-modal");
        if (modalOverlay) {
            modalOverlay.addEventListener("click", (e) => {
                if (e.target === modalOverlay) closeModal();
            });
        }

        const cancelBtn = $("#btn-modal-cancel");
        if (cancelBtn) cancelBtn.addEventListener("click", closeModal);

        // Modal form submit
        const form = $("#task-form");
        if (form) form.addEventListener("submit", handleFormSubmit);

        // Filters
        const filterPriority = $("#filter-priority");
        if (filterPriority) filterPriority.addEventListener("change", renderTasks);

        const filterDate = $("#filter-date");
        if (filterDate) filterDate.addEventListener("change", renderTasks);

        const filterStatus = $("#filter-status");
        if (filterStatus) filterStatus.addEventListener("change", renderTasks);
    }

    // ── Load Tasks ──
    async function loadTasks() {
        const tasksGrid = $(".tasks-grid");
        tasksGrid.innerHTML = `
            <div class="loading-overlay">
                <div class="spinner"></div>
                <span>Đang tải công việc...</span>
            </div>`;

        try {
            const data = await API.getTasks();
            allTasks = data.tasks || [];
            renderTasks();
            renderStats();
        } catch (error) {
            console.error("Failed to load tasks:", error);
            showToast(error.message, "error");
            tasksGrid.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state__icon">⚠️</div>
                    <div class="empty-state__title">Không thể tải dữ liệu</div>
                    <div class="empty-state__desc">${error.message}</div>
                </div>`;
        }
    }

    // ── Render Tasks ──
    function renderTasks() {
        const tasksGrid = $(".tasks-grid");
        const filtered = getFilteredTasks();

        if (filtered.length === 0) {
            tasksGrid.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state__icon">📋</div>
                    <div class="empty-state__title">Chưa có công việc nào</div>
                    <div class="empty-state__desc">Nhấn "Tạo mới" để thêm công việc đầu tiên</div>
                </div>`;
            return;
        }

        // Sắp xếp: pending trước, done sau; trong mỗi nhóm sắp theo createdAt mới nhất
        filtered.sort((a, b) => {
            if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
            return new Date(b.createdAt) - new Date(a.createdAt);
        });

        tasksGrid.innerHTML = filtered.map(task => createTaskCardHTML(task)).join("");

        // Gắn event cho các nút action
        tasksGrid.querySelectorAll("[data-action]").forEach(btn => {
            btn.addEventListener("click", handleTaskAction);
        });
    }

    function createTaskCardHTML(task) {
        const priorityLabels = { high: "Cao", medium: "Trung bình", low: "Thấp" };
        const statusLabels = { pending: "Đang làm", done: "Hoàn thành" };

        const doneClass = task.status === "done" ? "task-card--done" : "";
        const dueDateStr = task.dueDate
            ? new Date(task.dueDate).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" })
            : "";

        return `
        <div class="task-card ${doneClass}" data-priority="${task.priority}" data-id="${task.taskId}">
            <div class="task-card__header">
                <h3 class="task-card__title">${escapeHtml(task.title)}</h3>
                <div class="task-card__actions">
                    ${task.status === "pending"
                        ? `<button class="btn btn--ghost btn--icon" data-action="done" data-id="${task.taskId}" title="Đánh dấu hoàn thành">✓</button>`
                        : `<button class="btn btn--ghost btn--icon" data-action="undone" data-id="${task.taskId}" title="Chưa hoàn thành">↺</button>`
                    }
                    <button class="btn btn--ghost btn--icon" data-action="edit" data-id="${task.taskId}" title="Chỉnh sửa">✎</button>
                    <button class="btn btn--danger btn--icon" data-action="delete" data-id="${task.taskId}" title="Xóa">✕</button>
                </div>
            </div>
            ${task.description ? `<p class="task-card__desc">${escapeHtml(task.description)}</p>` : ""}
            <div class="task-card__meta">
                <span class="task-card__badge badge--priority-${task.priority}">
                    ● ${priorityLabels[task.priority] || task.priority}
                </span>
                <span class="task-card__badge badge--status-${task.status}">
                    ${statusLabels[task.status] || task.status}
                </span>
                ${dueDateStr ? `<span class="task-card__date">📅 ${dueDateStr}</span>` : ""}
            </div>
        </div>`;
    }

    // ── Stats ──
    function renderStats() {
        const total = allTasks.length;
        const pending = allTasks.filter(t => t.status === "pending").length;
        const done = allTasks.filter(t => t.status === "done").length;
        const highPri = allTasks.filter(t => t.priority === "high" && t.status === "pending").length;

        const statValues = $$(".stat-card__value");
        if (statValues.length >= 4) {
            statValues[0].textContent = total;
            statValues[1].textContent = pending;
            statValues[2].textContent = done;
            statValues[3].textContent = highPri;
        }
    }

    // ── Filters ──
    function getFilteredTasks() {
        let filtered = [...allTasks];

        const priority = $("#filter-priority")?.value;
        if (priority && priority !== "all") {
            filtered = filtered.filter(t => t.priority === priority);
        }

        const status = $("#filter-status")?.value;
        if (status && status !== "all") {
            filtered = filtered.filter(t => t.status === status);
        }

        const date = $("#filter-date")?.value;
        if (date) {
            filtered = filtered.filter(t => t.dueDate === date);
        }

        return filtered;
    }

    // ── Modal ──
    function openModal(task = null) {
        const modal = $("#task-modal");
        const title = $("#modal-title");
        const form = $("#task-form");

        if (task) {
            editingTaskId = task.taskId;
            title.textContent = "Chỉnh sửa công việc";
            form.title.value = task.title;
            form.description.value = task.description || "";
            form.priority.value = task.priority;
            form.dueDate.value = task.dueDate || "";
            form.status.value = task.status;
            form.status.closest(".form-group").style.display = "block";
        } else {
            editingTaskId = null;
            title.textContent = "Tạo công việc mới";
            form.reset();
            form.priority.value = "medium";
            form.status.closest(".form-group").style.display = "none";
        }

        modal.classList.add("active");
    }

    function closeModal() {
        const modal = $("#task-modal");
        modal.classList.remove("active");
        editingTaskId = null;
    }

    // ── Form Submit ──
    async function handleFormSubmit(e) {
        e.preventDefault();

        const form = e.target;
        const submitBtn = form.querySelector("button[type=submit]");
        const originalText = submitBtn.textContent;

        submitBtn.disabled = true;
        submitBtn.innerHTML = `<div class="spinner"></div> Đang lưu...`;

        const taskData = {
            title: form.title.value.trim(),
            description: form.description.value.trim(),
            priority: form.priority.value,
            dueDate: form.dueDate.value
        };

        try {
            if (editingTaskId) {
                taskData.status = form.status.value;
                await API.updateTask(editingTaskId, taskData);
                showToast("Cập nhật thành công!", "success");
            } else {
                await API.createTask(taskData);
                showToast("Tạo công việc thành công!", "success");
            }

            closeModal();
            await loadTasks();
        } catch (error) {
            console.error("Form submit error:", error);
            showToast(error.message, "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }

    // ── Task Actions (done/undone/edit/delete) ──
    async function handleTaskAction(e) {
        const btn = e.currentTarget;
        const action = btn.dataset.action;
        const taskId = btn.dataset.id;
        const task = allTasks.find(t => t.taskId === taskId);

        if (!task) return;

        switch (action) {
            case "done":
                await toggleStatus(task, "done");
                break;
            case "undone":
                await toggleStatus(task, "pending");
                break;
            case "edit":
                openModal(task);
                break;
            case "delete":
                await handleDelete(task);
                break;
        }
    }

    async function toggleStatus(task, newStatus) {
        try {
            await API.updateTask(task.taskId, { ...task, status: newStatus });
            showToast(
                newStatus === "done" ? "Đã hoàn thành! 🎉" : "Đã đánh dấu chưa hoàn thành",
                "success"
            );
            await loadTasks();
        } catch (error) {
            showToast(error.message, "error");
        }
    }

    async function handleDelete(task) {
        if (!confirm(`Bạn có chắc muốn xóa "${task.title}"?`)) return;

        try {
            await API.deleteTask(task.taskId);
            showToast("Đã xóa công việc", "success");
            await loadTasks();
        } catch (error) {
            showToast(error.message, "error");
        }
    }

    // ── Utils ──
    function escapeHtml(text) {
        const div = document.createElement("div");
        div.textContent = text;
        return div.innerHTML;
    }

    return { init };
})();

// Khởi tạo khi DOM sẵn sàng
document.addEventListener("DOMContentLoaded", () => App.init());
