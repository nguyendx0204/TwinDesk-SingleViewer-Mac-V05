# TwinDesk 3.6.5 + Single Viewer V0.6 (Linux)

Bản Linux V0.6 bổ sung đồng bộ nền/taskbar LXQt khi desktop đổi theo kích thước host. Phiên bản nền vẫn là 3.6.5; các gói Windows/macOS/Android đã phát hành trước đó vẫn mang tên V0.5.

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
- Trên Windows, Linux và macOS, Single Viewer bỏ qua thao tác lắc chuột ngay cả khi bạn bật tùy chọn này cho KVM thông thường.
- Giữ giới hạn giao thức 64 thiết bị và các thay đổi hỗ trợ màn hình/nhiều màn hình trong native helper.
- Máy đích Android dùng scrcpy qua USB/wireless debugging. iPhone/iPad không phải máy đích của Single Viewer, dù chức năng iOS của bản gốc vẫn còn.

Flick của 3.6.5 được tạm gỡ khỏi các cạnh khi Single Viewer nắm chuột, rồi khôi phục cấu hình KVM bình thường khi dừng. Các tính năng chia sẻ file, clipboard và chức năng gốc vẫn nằm trong ứng dụng; không thêm kéo file xuyên cạnh vào chế độ Single Viewer.

## Sử dụng

1. Ghép đôi và kết nối thiết bị trong TwinDesk, bật Multi-device.
2. Trên máy đích máy tính, cho phép chia sẻ màn hình và điều khiển từ xa; cấp quyền hệ điều hành cần thiết.
3. Đóng Receive Screen/Monitor 2 trước khi mở luồng Single Viewer để tránh hai viewer cùng trả lời một luồng.
4. Mở **Open Virtual Space**, kéo máy vào cạnh và thứ tự mong muốn.
5. Bấm **Start edge switching**, đưa chuột qua cạnh. Nhấn **Esc** để thoát.

## Mirror theo kích thước host — thử nghiệm

- Windows/macOS Single Viewer gửi kích thước pixel thật của màn hình host sang máy đích Linux. Máy đích phải chạy **X11**, cho phép chia sẻ/chuyển màn hình và điều khiển từ xa.
- Khi mở phiên xem/điều khiển, đổi tạm kích thước **desktop X11 đang dùng** theo độ phân giải host thực tế của từng phiên, giữ ứng dụng hiện tại; không tạo desktop Extend trống, không crop hay kéo giãn hình gửi sang host. **Không cố định 2880 × 1800**: các kích thước bên dưới chỉ là ví dụ kiểm thử, vẫn phụ thuộc giới hạn driver/capture. Cửa sổ ứng dụng có thể bị hệ điều hành sắp xếp lại.
- Trên LXQt (Lubuntu), helper gửi lại kích thước CRTC logic thực tế cho desktop/taskbar sau khi đổi framebuffer và sau khi khôi phục, kể cả đường bảo vệ sau crash. Không thoát `pcmanfm-qt`/`lxqt-panel`, không đóng cửa sổ thư mục và không sửa ảnh nền/chế độ wallpaper. Điều này sửa lỗi nền/taskbar giữ kích thước cũ ở góc trên trái. Chế độ hình nền do người dùng chọn vẫn được giữ nguyên.
- Nếu có mode vật lý đúng kích thước thì dùng mode đó. Nếu không có (ví dụ panel Lubuntu 1920 × 1080, host 2880 × 1800), dùng framebuffer X11 **2880 × 1800** và `--scale-from` để đưa cùng desktop đó lên panel 1080p. Không tạo modeline/timing vượt khả năng màn hình. Hình trên panel Lubuntu có thể nhỏ/méo vì khác tỷ lệ, nhưng desktop/capture gửi host có kích thước và tỷ lệ host.
- Nhánh framebuffer hiện yêu cầu **một màn hình đang hoạt động, không xoay, tại 0,0**, chưa có scaling/panning tùy chỉnh; kích thước host phải nằm trong giới hạn framebuffer của driver. Nếu driver từ chối hoặc Chromium không chụp đúng kích thước thì báo lỗi và khôi phục. Bản Linux cũ chỉ chọn mode vật lý; cần cài gói Linux sau sửa framebuffer này. Windows host dùng bản mirror-fit đã build trước đó, không cần hạ độ phân giải.
- Khi đóng viewer, mất kết nối hoặc thoát ứng dụng, khôi phục mode cũ. Một tiến trình bảo vệ riêng cố gắng khôi phục khoảng 6 giây sau khi tiến trình chính chết, nếu X11 còn hoạt động. Không bảo đảm khôi phục khi cả phiên đồ họa/hệ điều hành bị lỗi; không ghi đè một kích thước khác do người dùng đổi thủ công.
- Android: mở viewer có sẵn, chọn **Host resolution: On** để yêu cầu kích thước vùng xem trên Lubuntu. Hỗ trợ cảm ứng và chuột/phím ngoài; **Capture mouse · edges return** giữ chuột khi viewer có focus. Esc nhả chuột; đi quá một trong bốn cạnh khi không giữ phím/nút chuột sẽ đóng viewer và trở về ứng dụng Android.
- **Android chưa có bố cục/xâu chuỗi nhiều máy qua bốn cạnh như desktop.** Không bắt chuột toàn hệ thống hay tự bật viewer từ ứng dụng khác. Lựa chọn Host resolution vẫn phụ thuộc khả năng driver/capture, không tự cắt/kéo hình.
- Đã thử đổi desktop X11 thật từ 1920 × 1080 sang 2880 × 1800, Chromium capture đúng 2880 × 1800, rồi khôi phục framebuffer/transform/mode cũ bằng bài kiểm tra cục bộ. Chưa kiểm tra toàn bộ phiên điều khiển qua mạng từ Windows hoặc Android vật lý. Host resolution Android vẫn là tùy chọn thử nghiệm, không cam kết phủ toàn bộ panel có notch/cutout.

Ví dụ với Windows 2880 × 1800: mở Single Viewer vào Lubuntu để tự áp dụng; đóng viewer hoặc ngắt kết nối để khôi phục. Trong lúc xem, `xrandr --query` phải báo **Screen 0 … current 2880 x 1800**. Mode bên dưới DP-3 vẫn có thể là `1920x1080*`: đó là timing của panel, không phải kích thước desktop đang render. Sau khi ngắt, **Screen 0 … current 1920 x 1080** trở lại.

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
node shared/test/mirror-fit.js
node shared/test/mirror-fit-guard.js
node shared/test/mirror-fit-framebuffer.js
node shared/test/pcscreen-mirror-fit.test.js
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
