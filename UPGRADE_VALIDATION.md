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

- Build ứng dụng/native helper và gói cài đặt trên macOS, Android; build native helper Linux (máy hiện tại không có trình biên dịch C). Build Windows của commit nâng cấp trước thay đổi mirror-fit đã thành công, xem phần cập nhật bên dưới.
- Quyền ghi màn hình/Trợ năng/Input Monitoring, bắt chuột vật lý, nhiều màn hình, DPI, Wayland và điều khiển Android thật.
- Bài Windows Electron `tools/four.cjs` không chạy được cục bộ trên Linux; đã chạy thành công trong CI Windows cho commit nâng cấp trước thay đổi mirror-fit.

`npm ci --prefix linux` báo 18 cảnh báo lỗ hổng dependency (5 moderate, 11 high, 2 critical) với lockfile upstream. Chưa chạy `npm audit fix` hoặc đổi dependency ngoài phạm vi nâng cấp tính năng.

Kết quả mô phỏng không phải bảo đảm ứng dụng đã chạy được trên thiết bị thật. Cần build artifact trên từng nền tảng và thử trước khi thay bản đang dùng.

## Cập nhật mirror-fit (30/12/2026)

- Chạy lại `shared/test/*.js` (trừ benchmark): **434/434 đạt**. Hai bài Electron Linux/Mac bốn cạnh, chạy trên Linux với nguồn WebRTC tổng hợp: đạt.
- Kiểm tra cú pháp 1.581 file JS/CJS/MJS trước khi thêm bài tích hợp `pcscreen-mirror-fit.test.js`: đạt; bài tích hợp mới cũng chạy thành công.
- Bản nâng cấp trước: commit `7afb0cc54d843e77e2cbf58bd7e9440011371cc5`; Windows CI run `52598529354` thành công, gồm `tools/four.cjs`. Artifact này **chưa có** mirror-fit.
- Thêm kiểm thử mode X11, đổi kích thước nhiều lần/khôi phục mode gốc, tranh quyền sở hữu, driver từ chối, không đổi màn hình nếu tiến trình bảo vệ chưa xác nhận, DPI host, chờ xác nhận kích thước và bỏ offer cũ khi restart, bridge chuột Android.
- `mirror-fit-guard.js`: chạy tiến trình bảo vệ với `xrandr` giả, ngắt IPC mô phỏng tiến trình cha chết; xác nhận khôi phục mode và giữ thay đổi thủ công. Không phải thử crash trên màn hình thật.
- Trạng thái Android theo callback pointer capture thật; nhả chuột/phím khi mất focus và không gửi key-up Esc lẻ sang máy đích.
- Chưa triển khai bố cục/chuyển liên tiếp nhiều máy qua cạnh trên Android. Không tính việc đóng viewer qua cạnh là hoàn tất yêu cầu này.
- Chưa xác minh độ phân giải X11 thật, khôi phục sau crash/mất mạng thật, touch, bàn phím ngoài và pointer capture Android trên thiết bị.

### Artifact CI đã tạo

| Nền tảng | Commit | Run thành công | Artifact |
| --- | --- | --- | --- |
| Windows x64 portable | `b2eab80a` | [52616651115](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52616651115) | [Windows x64](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52616651115/artifacts/18185232118) |
| Linux x64, ARM64 | `b2eab80a` | [52616651118](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52616651118) | [x64](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52616651118/artifacts/18183229827), [ARM64](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52616651118/artifacts/18185582427) |
| Android Standard/Full | `f74e7802` | [52617297126](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52617297126) | [APK](https://github.com/nguyendx0204/TwinDesk-SingleViewer-Mac-V05/actions/runs/52617297126/artifacts/18186276532) |

Windows đã qua kiểm thử policy/transport và Electron bốn cạnh trong CI. Linux đã build native helper, qua kiểm thử mirror-fit/tiến trình khôi phục và Electron, kiểm tra nội dung gói `.deb`/AppImage trên cả hai kiến trúc. Android đã build cả hai flavor, xác minh chữ ký APK và tạo checksum. Lần build Android đầu `52616651117` lỗi kiểu tham số JSON; commit `f74e7802` chỉ sửa lỗi Android này, không đổi mã Windows/Linux. Chưa build macOS ở đợt mirror-fit này.

Các artifact là bản thử nghiệm, không phải kiểm thử thiết bị thật. Windows portable chưa ký chứng chỉ phát hành; khóa ký Android theo cấu hình CI, không bảo đảm cài đè APK cũ.

## Sửa yêu cầu desktop theo host khi panel không có mode tương ứng

### Đồng bộ LXQt sau khi đổi framebuffer

- Thử phiên thực phát hiện kiểm tra kích thước capture chưa đủ: LXQt/Qt 5 giữ hình nền/taskbar theo kích thước mode panel cũ, dù framebuffer đã đổi. Artifact run `52736914431` vẫn có lỗi này.
- Thêm helper `twindesk-desktop-sync`: đọc CRTC logic hiện tại từ X server, xác nhận khớp framebuffer/yêu cầu, rồi gửi RandR CRTC notification trực tiếp đến cửa sổ desktop/taskbar LXQt. Không restart tiến trình, không đổi cấu hình wallpaper và không đóng cửa sổ thư mục. Chỉ dùng cho nhánh framebuffer một màn hình; không đổi giới hạn Wayland/nhiều màn hình đã nêu.
- Gọi đồng bộ trước khi bắt đầu capture, sau khi khôi phục bình thường/lỗi, khi thoát đồng bộ và qua tiến trình bảo vệ sau crash. Nếu đồng bộ thất bại lúc bắt đầu, khôi phục cấu hình gốc và báo lỗi.
- Kiểm tra thật trên X11 với `--verify-lxqt`: **1920 × 1080 → 2560 × 1600 → khôi phục**, rồi **1920 × 1080 → 2880 × 1800 → khôi phục**. Cả hai lần Chromium capture đúng kích thước yêu cầu; cửa sổ desktop cập nhật đúng và giữ nguyên window ID của desktop/taskbar/cửa sổ thư mục. Không dùng thủ thuật chỉ resize cửa sổ desktop mà bỏ qua cache QScreen.
- Có test C trên Xvfb cho payload RandR, chỉ gửi tới shell, không tác động cửa sổ thư mục và từ chối kích thước không khớp server; test JS cho vòng đời cập nhật/khôi phục/thử lại khi lỗi. Chưa kiểm chứng lại toàn bộ phiên Windows → Lubuntu sau bản sửa LXQt này.

Kích thước được lấy từ host cho từng phiên, không cố định 2880 × 1800. Bài kiểm tra capture cục bộ nhận `--width=<pixel host> --height=<pixel host>` cùng `--apply-display-change`; các số đã ghi bên dưới là kết quả lần chạy trước, không phải hằng số của tính năng.

Các artifact Linux trong bảng trên vẫn là bản trước sửa framebuffer, **chưa đáp ứng trường hợp Lubuntu 1080p → host 2880 × 1800**.

- Giữ desktop/app hiện tại, mở rộng kích thước render X11 theo host rồi resample riêng scanout về timing panel cũ bằng `xrandr --scale-from`. Không dùng desktop Extend trống, không tạo modeline và không upscale một ảnh capture 1080p để giả 2880 × 1800.
- Thêm kiểm thử fixture DP-3 chỉ công bố 1920 × 1080: yêu cầu 2880 × 1800, đổi tiếp 2560 × 1600, khôi phục framebuffer/transform/mode gốc; từ chối nhiều màn hình, transform có sẵn, vượt giới hạn framebuffer và driver lỗi. Tiến trình bảo vệ sau crash khôi phục cả framebuffer/transform, không chỉ mode.
- `tools/linux-host-fit-capture.cjs --apply-display-change` đã chạy với Electron trên phiên X11 thật: desktop ban đầu **1920 × 1080**, desktop và Chromium capture sau đổi **2880 × 1800**, sau đó xác nhận trở về **1920 × 1080** và transform identity. Không lưu ảnh hoặc nội dung màn hình. Bài này thay đổi màn hình tạm thời, chỉ chạy khi chủ động cho phép và không có phiên remote khác.
- Sender kiểm tra kích thước track capture thật trước offer, không cho Android detail tự giảm kích thước trong phiên host-fit, giữ độ phân giải khi WebRTC thích nghi. Nếu backend không expose desktop mới, báo lỗi thay vì crop/stretch âm thầm.
- Chưa thử phiên Single Viewer qua mạng từ Windows 2880 × 1800 và bàn phím/chuột vật lý sau thay đổi này. Không suy rộng kết quả capture cục bộ thành kiểm chứng end-to-end Windows.
- Chạy lại toàn bộ kiểm thử shared: **435/435 đạt**; Electron Linux bốn cạnh với nguồn WebRTC tổng hợp: đạt.
