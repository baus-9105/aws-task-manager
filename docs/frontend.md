# Frontend Documentation

## 1. Tổng quan

Frontend là ứng dụng Single Page Application (SPA) được xây dựng bằng **vanilla HTML/CSS/JavaScript** — không sử dụng framework. Ứng dụng được host trên **S3 (private)** và phân phối qua **CloudFront (OAC)**.

### Cấu trúc thư mục

```
frontend/
├── index.html          # Trang chính — danh sách tasks, CRUD, filters
├── login.html          # Trang đăng nhập
├── signup.html         # Trang đăng ký tài khoản
├── confirm.html        # Trang xác nhận email (verification code)
├── css/
│   └── style.css       # Stylesheet — dark theme, glassmorphism, responsive
└── js/
    ├── config.js       # Cấu hình API Gateway URL, Cognito settings
    ├── auth.js         # Module xác thực Cognito (IIFE pattern)
    ├── api.js          # Module gọi API Gateway (IIFE pattern)
    └── app.js          # Logic CRUD chính, UI rendering (IIFE pattern)
```

---

## 2. Các trang HTML

### 2.1 `login.html` — Đăng nhập

**Luồng hoạt động:**
1. Trang load → kiểm tra nếu đã có token hợp lệ → redirect về `index.html`
2. User nhập email + password → submit form
3. Gọi `Auth.signIn(email, password)` → Cognito `InitiateAuth` API
4. Thành công → lưu JWT tokens vào `sessionStorage` → redirect `index.html`
5. Lỗi → hiển thị toast thông báo phù hợp

**Xử lý lỗi đặc biệt:**
| Cognito Error | Hành động |
|---------------|-----------|
| `UserNotConfirmedException` | Redirect sang `confirm.html` để xác nhận email |
| `NotAuthorizedException` | Hiện "Email hoặc mật khẩu không đúng" |
| `UserNotFoundException` | Hiện "Tài khoản không tồn tại" |

### 2.2 `signup.html` — Đăng ký

**Luồng hoạt động:**
1. Kiểm tra đã login → redirect nếu có
2. User nhập email + password + confirm password
3. Validate: password khớp nhau
4. Gọi `Auth.signUp(email, password)` → Cognito `SignUp` API
5. Thành công → lưu email vào `sessionStorage` → redirect `confirm.html`

**Xử lý lỗi:**
| Cognito Error | Hiển thị |
|---------------|----------|
| `UsernameExistsException` | "Email này đã được đăng ký" |
| `InvalidPasswordException` | "Mật khẩu phải có ít nhất 8 ký tự..." |

### 2.3 `confirm.html` — Xác nhận Email

**Luồng hoạt động:**
1. Auto-fill email từ `sessionStorage.confirmEmail` (nếu vừa đăng ký)
2. User nhập mã xác nhận 6 số từ email
3. Gọi `Auth.confirmSignUp(email, code)` → Cognito `ConfirmSignUp` API
4. Thành công → redirect `login.html`
5. Có nút "Gửi lại mã" → gọi `Auth.resendConfirmationCode(email)`

### 2.4 `index.html` — Trang chính

Trang được bảo vệ bởi `Auth.requireAuth()` — nếu chưa login sẽ redirect sang `login.html`.

**Các thành phần UI:**

| Component | Mô tả |
|-----------|-------|
| **Header** | Logo + tên app + email user + nút Đăng xuất |
| **Stats Bar** | 4 card: Tổng cộng, Đang làm, Hoàn thành, Ưu tiên cao |
| **Toolbar** | 3 bộ lọc (ưu tiên, trạng thái, ngày) + nút "Tạo mới" |
| **Tasks Grid** | Danh sách task cards |
| **Modal** | Form tạo/chỉnh sửa task (overlay) |
| **Toast** | Thông báo thành công/lỗi (góc phải trên) |

---

## 3. JavaScript Modules

### 3.1 `config.js` — Cấu hình

```javascript
const CONFIG = {
    API_BASE_URL: "https://YOUR_API_GATEWAY_ID.execute-api.ap-southeast-1.amazonaws.com/prod",
    COGNITO_REGION: "ap-southeast-1",
    COGNITO_USER_POOL_ID: "ap-southeast-1_XXXXXXXXX",
    COGNITO_CLIENT_ID: "YOUR_COGNITO_APP_CLIENT_ID",
    CLOUDFRONT_DOMAIN: "https://YOUR_CLOUDFRONT_DISTRIBUTION.cloudfront.net"
};
```

> ⚠️ **BẮT BUỘC cập nhật** tất cả giá trị placeholder sau khi tạo tài nguyên AWS.

| Field | Lấy từ đâu |
|-------|-------------|
| `API_BASE_URL` | API Gateway → Stages → prod → Invoke URL |
| `COGNITO_USER_POOL_ID` | Cognito → User Pools → Pool ID |
| `COGNITO_CLIENT_ID` | Cognito → User Pools → App integration → App client ID |
| `CLOUDFRONT_DOMAIN` | CloudFront → Distributions → Domain name |

### 3.2 `auth.js` — Module xác thực

Module sử dụng **IIFE pattern** (Immediately Invoked Function Expression) để tạo namespace `Auth`.

**Cách xác thực:** Gọi trực tiếp Cognito API endpoint qua `fetch()` — không cần SDK:
```
POST https://cognito-idp.ap-southeast-1.amazonaws.com/
Header: X-Amz-Target: AWSCognitoIdentityProviderService.{Action}
Body: JSON payload
```

> **Lưu ý:** Cognito App Client phải bật `ALLOW_USER_PASSWORD_AUTH` flow.

**API công khai:**

| Method | Mô tả | Trả về |
|--------|-------|--------|
| `Auth.signUp(email, password)` | Đăng ký tài khoản mới | Promise |
| `Auth.confirmSignUp(email, code)` | Xác nhận email | Promise |
| `Auth.signIn(email, password)` | Đăng nhập → lưu tokens | Promise |
| `Auth.signOut()` | Xóa tokens → redirect login | void |
| `Auth.isLoggedIn()` | Kiểm tra token còn hạn | boolean |
| `Auth.requireAuth()` | Guard — redirect nếu chưa login | boolean |
| `Auth.redirectIfLoggedIn()` | Redirect nếu đã login (cho login/signup pages) | void |
| `Auth.getIdToken()` | Lấy ID Token (gửi kèm API calls) | string \| null |
| `Auth.getUserEmail()` | Decode email từ JWT | string \| null |
| `Auth.getUserSub()` | Decode user ID (sub) từ JWT | string \| null |
| `Auth.resendConfirmationCode(email)` | Gửi lại mã xác nhận | Promise |

**Cách lưu token:**
- Tokens lưu trong `sessionStorage` (tự xóa khi đóng tab)
- 3 tokens: `idToken`, `accessToken`, `refreshToken`
- Kiểm tra hết hạn: decode JWT payload → so sánh `exp` với `Date.now()`

### 3.3 `api.js` — Module gọi API

Module `API` đóng gói tất cả HTTP calls tới API Gateway.

**Cơ chế hoạt động:**
1. Mỗi request tự động gắn `Authorization: <idToken>` header
2. Nếu nhận 401 → tự động gọi `Auth.signOut()` (token hết hạn)
3. Response luôn được parse JSON

**API công khai:**

| Method | HTTP | Path | Body | Trả về |
|--------|------|------|------|--------|
| `API.getTasks()` | GET | `/tasks` | — | `{ tasks: [...] }` |
| `API.createTask(data)` | POST | `/tasks` | `{ title, description, priority, dueDate }` | `{ task: {...} }` |
| `API.updateTask(id, data)` | PUT | `/tasks/{id}` | `{ title, description, priority, dueDate, status }` | `{ task: {...} }` |
| `API.deleteTask(id)` | DELETE | `/tasks/{id}` | — | `{ taskId }` |

### 3.4 `app.js` — Logic chính

Module `App` quản lý toàn bộ UI và business logic của trang chính.

**Kiến trúc nội bộ:**

```
App.init()
  ├── Auth.requireAuth()         # Guard — redirect nếu chưa login
  ├── renderHeader()             # Hiển thị email user
  ├── setupEventListeners()      # Bind events cho buttons, filters, modal
  └── loadTasks()                # Gọi API.getTasks() → renderTasks() + renderStats()
```

**Luồng CRUD:**

| Thao tác | Flow |
|----------|------|
| **Tạo** | Nút "Tạo mới" → `openModal()` → fill form → submit → `API.createTask()` → `loadTasks()` |
| **Sửa** | Nút ✎ trên card → `openModal(task)` → prefill form → submit → `API.updateTask()` → `loadTasks()` |
| **Xóa** | Nút ✕ → `confirm()` dialog → `API.deleteTask()` → `loadTasks()` |
| **Hoàn thành** | Nút ✓ → `API.updateTask(id, { status: "done" })` → `loadTasks()` |

**Bộ lọc (Client-side filtering):**

Filters hoạt động trên client — lọc mảng `allTasks` đã tải về:

| Filter | Element | Logic |
|--------|---------|-------|
| Ưu tiên | `#filter-priority` (select) | `task.priority === value` |
| Trạng thái | `#filter-status` (select) | `task.status === value` |
| Ngày hết hạn | `#filter-date` (date input) | `task.dueDate === value` |

**Sắp xếp:** Tasks pending hiển thị trước done; trong mỗi nhóm sắp theo `createdAt` mới nhất.

---

## 4. Thiết kế UI/UX

### 4.1 Design System

**Color Palette (Dark Theme):**

| Variable | Hex | Sử dụng |
|----------|-----|---------|
| `--bg-primary` | `#0f0f1a` | Background chính |
| `--bg-secondary` | `#161625` | Card, modal backgrounds |
| `--accent-primary` | `#6c5ce7` | Buttons, highlights |
| `--accent-secondary` | `#a29bfe` | Gradient, links |
| `--priority-high` | `#e17055` | Badge ưu tiên Cao |
| `--priority-medium` | `#fdcb6e` | Badge ưu tiên Trung bình |
| `--priority-low` | `#00b894` | Badge ưu tiên Thấp |

**Typography:** Inter (Google Fonts) — weights: 300–800

**Effects:**
- Glassmorphism: `backdrop-filter: blur(20px)` + semi-transparent backgrounds
- Gradient background: 3 radial gradients overlay
- Hover animations: `translateY(-2px)` + enhanced shadow
- Toast notifications: Slide-in/out animations

### 4.2 Responsive Breakpoints

| Breakpoint | Thay đổi |
|------------|----------|
| `> 768px` | Layout đầy đủ, task actions ẩn khi không hover |
| `≤ 768px` | Header stack dọc, toolbar stack dọc, actions luôn hiển thị |
| `≤ 480px` | Padding giảm, stats grid 2 cột |

### 4.3 Task Card

Mỗi task card có:
- **Dải màu bên trái** (4px) — biểu thị priority (đỏ/vàng/xanh)
- **Title** — gạch ngang khi status = done
- **Description** — hiện nếu có, màu secondary
- **Badges** — priority + status
- **Due date** — icon 📅 + ngày format vi-VN
- **Actions** — ẩn khi không hover (desktop), hiện khi hover:
  - ✓ Toggle done/undone
  - ✎ Edit (mở modal)
  - ✕ Delete (confirm dialog)

---

## 5. Bảo mật Frontend

| Biện pháp | Triển khai |
|-----------|-----------|
| Token storage | `sessionStorage` — tự xóa khi đóng tab (an toàn hơn `localStorage`) |
| XSS protection | `escapeHtml()` — sanitize tất cả user input trước khi render DOM |
| Auth guard | `Auth.requireAuth()` trên mỗi trang protected |
| Token expiry | Kiểm tra `exp` claim trong JWT payload |
| CORS | API chỉ chấp nhận requests từ CloudFront domain |

---

## 6. Thứ tự load scripts

Thứ tự trong `<script>` tags rất quan trọng vì các module phụ thuộc lẫn nhau:

```
1. config.js  → CONFIG object (không phụ thuộc gì)
2. auth.js    → Auth module (phụ thuộc CONFIG)
3. api.js     → API module (phụ thuộc CONFIG + Auth)
4. app.js     → App module (phụ thuộc Auth + API) — chỉ có trong index.html
```

Các trang `login.html`, `signup.html`, `confirm.html` chỉ load `config.js` + `auth.js` và có inline script riêng.
