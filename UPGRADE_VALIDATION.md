# Kiểm tra nâng cấp Single Viewer lên TwinDesk 3.6.5

## Phạm vi

Mã gốc: `b1f905b6740b1c96bfa52ef799d3fd6c4e39cd9b`.
Mã Single Viewer trước nâng cấp: `1ae1c4d`.
Môi trường thực thi: Linux x64, Node.js 24.12.0, Electron từ lockfile của bản gốc.

## Đã kiểm tra

- Kiểm tra cú pháp 1.547 file JavaScript (bao gồm bài kiểm thử nâng cấp mới): đạt.
- 6 file kiểm thử Single Viewer ban đầu: đạt, gồm coordinator, decoder, transport, session, hình học và mô phỏng 50 máy/99 lần chuyển; tối đa 2 luồng.
- `shared/test/virtual-upgrade.test.js`: đạt cho cả ba triển khai session Windows, Linux và Mac, gồm bốn cạnh, chờ khung hình, cách ly Flick và Esc khôi phục KVM.
- 29 file kiểm thử KVM/layout/viewer trên mã Windows, Linux và Mac, chạy bằng Node trên Linux: đạt. Có bài ghép đôi TLS/WebSocket với 50 phiên kết nối loopback; không phải 50 máy vật lý.
- Electron `tools/linux-four.cjs`: đạt sau nâng cấp. Kéo/xếp bố cục, lưu và reload, bốn cạnh, đi tiếp/quay lại, Esc và kiểm tra pixel khung hình từ 8 nguồn WebRTC tổng hợp; tối đa 2 luồng và giải phóng về 0.
- Electron `tools/mac-four.cjs`, chạy trên Linux: đạt cùng bài mô phỏng bốn cạnh. Không kiểm tra API toàn màn hình macOS thật hoặc native helper Swift.
- Hai bài i18n của upstream từng lỗi khi nạp IPC sau tích hợp đã được sửa và chạy lại đạt: `i18n-integration.js`, `i18n-mac.js`.
- Chạy lại toàn bộ 431 file `shared/test/*.js` (trừ benchmark `movebench.js`): 431/431 đạt, bao gồm `files-resume.js` với ngưỡng 180 giây mỗi file.
- Bốn workflow Single Viewer: phân tích YAML thành công. Đây không phải kết quả chạy GitHub Actions.
- Không có file upstream nào bị xóa so với commit nền 3.6.5.

## Chưa được xác minh

- Build ứng dụng/native helper và gói cài đặt trên macOS, Windows, Android; build native helper Linux (máy hiện tại không có trình biên dịch C).
- Quyền ghi màn hình/Trợ năng/Input Monitoring, bắt chuột vật lý, nhiều màn hình, DPI, Wayland và điều khiển Android thật.
- Bài Windows Electron `tools/four.cjs` không chạy được vì thiếu bản Windows đã đóng gói tại `windows/dist/win-unpacked`; không tính là kiểm thử đạt. Script đã bổ sung thông báo thiếu gói và thoát ngay để CI không treo ở hộp thoại Electron.
- Các workflow CI chỉ mới được cập nhật; chưa push hay kích hoạt trên GitHub.

`npm ci --prefix linux` báo 18 cảnh báo lỗ hổng dependency (5 moderate, 11 high, 2 critical) với lockfile upstream. Chưa chạy `npm audit fix` hoặc đổi dependency ngoài phạm vi nâng cấp tính năng.

Kết quả mô phỏng không phải bảo đảm ứng dụng đã chạy được trên thiết bị thật. Cần build artifact trên từng nền tảng và thử trước khi thay bản đang dùng.
