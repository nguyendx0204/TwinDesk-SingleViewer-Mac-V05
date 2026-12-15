# TwinDesk Single Viewer V0.5 cho Mac

Gói mã nguồn thử nghiệm. Chưa biên dịch hoặc chạy trên macOS. Đã chạy sáu bộ kiểm thử JavaScript của Mac trên Windows và thử giao diện Electron bằng tám nguồn WebRTC mô phỏng, 12 lượt chuyển đúng hình và đúng máy nhận chuột. Chưa xác minh quyền, Esc vật lý, toàn màn hình, Android và kết nối máy thật trên Mac.

## Tạo ứng dụng trên Mac

Cần máy Mac với Xcode Command Line Tools có swiftc, Node.js 24 kèm npm, Python 3 và Internet để tải thư viện, Electron và adb. Thoát TwinDesk đang chạy. Giải nén ZIP, mở Terminal ở thư mục chứa Build-Mac.command và chạy lệnh sau.

    bash Build-Mac.command

Script tự chọn kiến trúc máy. Có thể chỉ định arm64 cho Apple Silicon hoặc x64 cho Intel sau tên script. Khi thành công, mở mac/dist/TwinDesk.app. File DMG sẽ ở cùng thư mục. Nếu tạo DMG thất bại sau khi đã hiện Built, vẫn có thể thử file app. Bản build cục bộ sử dụng cách ký phát triển của dự án gốc, chưa được Apple công chứng. Phiên bản ứng dụng nền giữ nguyên 3.3.4. Xác nhận V0.5 ở cửa sổ Virtual Space.

## Sử dụng

- Mac làm máy đích cho Windows. Ghép đôi trong TwinDesk, cấp quyền ghi màn hình và Trợ năng cho TwinDesk, bật chia sẻ màn hình và cho phép điều khiển. Trên Windows mở Virtual Space và kéo Mac vào cạnh mong muốn.
- Mac làm host. Bật Multi-device, cho phép Trợ năng và Giám sát đầu vào, chọn Open Virtual Space. Đóng Receive Screen trước khi dùng. Kéo thiết bị vào Top, Bottom, Left hoặc Right. Máy số 1 gần host nhất. Bấm Start edge switching. Đi cùng hướng để tiến, đi ngược để lùi, Esc để về Mac và tắt bắt cạnh.

