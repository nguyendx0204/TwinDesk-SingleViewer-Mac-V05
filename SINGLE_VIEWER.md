# TwinDesk 3.6.5 + Single Viewer V0.5

## Nền nâng cấp

- Bản tùy chỉnh cũ: `1ae1c4d`, nền ứng dụng 3.3.4.
- Bản gốc được tích hợp: `b1f905b6740b1c96bfa52ef799d3fd6c4e39cd9b` trên `inukaasith/twindesk/main`, phiên bản ứng dụng 3.6.5.
- Giữ toàn bộ cây mã nguồn mới, tài liệu và workflow của bản gốc, bao gồm iOS và Android TV; áp dụng lại các thay đổi Single Viewer thay vì ghi đè bằng mã 3.3.4.
- Nhánh nâng cấp: `upgrade/single-viewer-3.6.5`. Nhánh `main` của repo tùy chỉnh vẫn giữ nguyên V0.5 cũ.

## Tính năng giữ lại

- Virtual Space trên macOS, Windows và Linux; host vẫn dùng desktop gốc, không chụp lại màn hình host.
- Kéo thiết bị vào Top, Bottom, Left, Right; xếp thứ tự theo từng cạnh và lưu bố cục vào `single-viewer-layout.json`.
- Qua cạnh host để mở máy đầu tiên, đi tiếp để sang máy kế bên, đi ngược để lùi về host.
- Một hình ảnh từ xa hiển thị toàn màn hình; quyền nhập liệu chỉ chuyển sau khi có khung hình đã giải mã.
- Tải trước máy lân cận, giữ luồng quay lại trong thời gian ngắn; tối đa hai luồng mở cùng lúc.
- Esc trả về host và tắt bắt cạnh. Có timeout, giải phóng phím/nút chuột và dừng khi viewer/helper hoặc kết nối lỗi.
- Giữ giới hạn giao thức 64 thiết bị và các thay đổi hỗ trợ màn hình/nhiều màn hình trong native helper.
- Máy đích Android dùng scrcpy qua USB/wireless debugging. iPhone/iPad không phải máy đích của Single Viewer, dù chức năng iOS của bản gốc vẫn còn.

Flick của 3.6.5 được tạm gỡ khỏi các cạnh khi Single Viewer nắm chuột, rồi khôi phục cấu hình KVM bình thường khi dừng. Các tính năng chia sẻ file, clipboard và chức năng gốc vẫn nằm trong ứng dụng; không thêm kéo file xuyên cạnh vào chế độ Single Viewer.

## Sử dụng

1. Ghép đôi và kết nối thiết bị trong TwinDesk, bật Multi-device.
2. Trên máy đích máy tính, cho phép chia sẻ màn hình và điều khiển từ xa; cấp quyền hệ điều hành cần thiết.
3. Đóng Receive Screen/Monitor 2 trước khi mở luồng Single Viewer để tránh hai viewer cùng trả lời một luồng.
4. Mở **Open Virtual Space**, kéo máy vào cạnh và thứ tự mong muốn.
5. Bấm **Start edge switching**, đưa chuột qua cạnh. Nhấn **Esc** để thoát.

## Build

GitHub Actions: chọn workflow có tên **TwinDesk 3.6.5 Single Viewer V0.5**, chọn đúng nhánh nâng cấp rồi **Run workflow**. Tải file trong Artifacts. Các workflow này chỉ tạo artifact, không tự phát hành release.

Mac cần Xcode Command Line Tools, Node.js 24/npm, Python 3 và Internet:

```sh
bash Build-Mac.command        # kiến trúc hiện tại
bash Build-Mac.command arm64  # Apple Silicon
bash Build-Mac.command x64    # Intel
```

Ứng dụng và DMG nằm trong `mac/dist/`. Tên DMG chứa cả V0.5 và phiên bản nền 3.6.5. Chứng chỉ phát triển không phải chứng chỉ Apple Developer ID/notarization.

Linux và Windows: hướng dẫn build gốc trong `README.md` vẫn áp dụng. Bộ đóng gói đã được bổ sung thư mục `shared/virtual-space`, đồng thời giữ các tài nguyên mới của 3.6.5.

Android Standard/Full cùng dùng phiên bản 3.6.5 của bản gốc. Đặt secret `ANDROID_KEYSTORE` bằng khóa cũ nếu muốn cài đè. Không có secret thì CI dùng khóa debug tạm của runner, không đảm bảo cài đè được bản đã có.

## Kiểm thử

```sh
node shared/test/virtual-upgrade.test.js
node shared/test/virtual-session.test.js
node shared/test/virtual-stream.test.js
node shared/test/virtual-transport.test.js
node shared/test/virtual-scale.test.js
```

Kiểm thử Electron trên Linux (cần phiên đồ họa hoặc `xvfb-run -a`):

```sh
NODE_PATH="$PWD/linux/node_modules" linux/node_modules/.bin/electron tools/linux-four.cjs
```

`tools/mac-four.cjs` và `tools/four.cjs` dùng trên macOS và Windows tương ứng. Đây là nguồn WebRTC tổng hợp và sự kiện chuột/phím mô phỏng, không thay thế kiểm tra quyền hệ điều hành và thiết bị thật. Kết quả nâng cấp cục bộ được ghi trong `UPGRADE_VALIDATION.md`.

## Giới hạn và cập nhật sau này

- Mô hình/giao diện có thể chứa 127 máy từ xa, nhưng giao thức hiện giới hạn 64. Kiểm thử 50 máy không chứng minh tải thực tế với 50 thiết bị vật lý.
- Bộ cập nhật tự động vẫn theo cơ chế của dự án gốc. Cài bản phát hành chính thức có thể thay thế ứng dụng tùy chỉnh và làm mất Single Viewer; dùng các artifact tự build để cập nhật bản này.
- Chưa có cam kết tương thích toàn bộ thiết bị thật cho đến khi build và thử trên từng hệ điều hành.
