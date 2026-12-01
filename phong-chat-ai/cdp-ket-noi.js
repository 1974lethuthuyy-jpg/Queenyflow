// Client CDP (Chrome DevTools Protocol) tối giản cho trình duyệt riêng của AI (trinh-duyet.js).
// - Lệnh gửi theo id, kết quả về qua Promise; trình duyệt báo lỗi → reject đúng thông báo của nó.
// - Chế độ "flatten": mọi phiên (tab đã gắn bằng Target.attachToTarget {flatten:true}) dùng chung một WebSocket, phân
//   biệt bằng sessionId — lệnh gửi kèm sessionId, sự kiện được định tuyến về đúng phiên.
// - Transport tiêm vào được (kiểm thử): mặc định là WebSocket toàn cục của Node 24 trong Electron 45, không thêm gói npm.
//   WebSocket này không gửi header Origin nên trình duyệt nhận mà không cần cờ mở origin.
// - Chỉ nối tới đúng dạng ws://127.0.0.1:<cổng>/devtools/browser/<uuid>: cổng cục bộ của trình duyệt do app tự mở.
"use strict";

const DIA_CHI_CDP = /^ws:\/\/127\.0\.0\.1:\d{1,5}\/devtools\/browser\/[0-9a-f-]{36}$/;

function laDiaChiCdp(s) {
  if (typeof s !== "string" || !DIA_CHI_CDP.test(s)) return false;
  const cong = Number(/^ws:\/\/127\.0\.0\.1:(\d+)\//.exec(s)[1]);
  return cong >= 1 && cong <= 65535;
}

const boQua = () => {};

/**
 * Nối tới trình duyệt. Trả về Promise<client>:
 *   gui(method, params?, sessionId?, { thoiGianMs }?) → Promise<result>
 *   on(method, cb(params, sessionId)) → hủy        — sự kiện của mọi phiên (và của chính trình duyệt: sessionId rỗng)
 *   phien(sessionId) → { sessionId, gui(method, params?), on(method, cb(params)) } — chỉ sự kiện của phiên đó
 *   onDong(cb(lyDo)) → hủy; dong(); daDong
 * tuyChon: { taoSocket(url) → đối tượng kiểu WebSocket (onopen/onmessage/onclose/onerror, send, close),
 *            thoiGianMs: chờ nối (10 s), thoiGianLenhMs: chờ mỗi lệnh (15 s) }
 */
function noiCdp(diaChi, tuyChon = {}) {
  const { taoSocket = (u) => new WebSocket(u), thoiGianMs = 10_000, thoiGianLenhMs = 15_000 } = tuyChon;
  return new Promise((resolve, reject) => {
    if (!laDiaChiCdp(diaChi)) {
      reject(new Error("Địa chỉ CDP không hợp lệ"));
      return;
    }
    let ws;
    try {
      ws = taoSocket(diaChi);
    } catch (e) {
      reject(e);
      return;
    }
    let daMo = false;
    let daDong = false;
    let soLenh = 0;
    const choTraLoi = new Map(); // id → { resolve, reject, hen }
    const nguoiNghe = new Map(); // method → Set<cb(params, sessionId)>
    const ngheDong = new Set();

    const ketThuc = (lyDo) => {
      if (daDong) return;
      daDong = true;
      clearTimeout(henNoi);
      for (const c of choTraLoi.values()) {
        clearTimeout(c.hen);
        c.reject(new Error(lyDo));
      }
      choTraLoi.clear();
      for (const f of [...ngheDong]) {
        try {
          f(lyDo);
        } catch {
          // người nghe lỗi không được chặn người khác
        }
      }
      ngheDong.clear();
    };
    const henNoi = setTimeout(() => {
      if (daMo) return;
      try {
        ws.close();
      } catch {
        // bỏ qua
      }
      ketThuc("Hết giờ chờ nối CDP");
      reject(new Error("Hết giờ chờ nối CDP"));
    }, thoiGianMs);

    const client = {
      get daDong() {
        return daDong;
      },
      gui(method, params = {}, sessionId, { thoiGianMs: han = thoiGianLenhMs } = {}) {
        if (daDong) return Promise.reject(new Error("Kết nối CDP đã đóng"));
        const id = ++soLenh;
        const tin = { id, method, params: params || {} };
        if (sessionId) tin.sessionId = sessionId;
        return new Promise((ok, loi) => {
          const hen = setTimeout(() => {
            choTraLoi.delete(id);
            loi(new Error(`Hết giờ chờ ${method}`));
          }, han);
          choTraLoi.set(id, { resolve: ok, reject: loi, hen });
          try {
            ws.send(JSON.stringify(tin));
          } catch (e) {
            clearTimeout(hen);
            choTraLoi.delete(id);
            loi(e);
          }
        });
      },
      on(method, cb) {
        if (!nguoiNghe.has(method)) nguoiNghe.set(method, new Set());
        nguoiNghe.get(method).add(cb);
        return () => nguoiNghe.get(method)?.delete(cb);
      },
      phien(sessionId) {
        return {
          sessionId,
          gui: (method, params, tc) => client.gui(method, params, sessionId, tc),
          on: (method, cb) =>
            client.on(method, (params, sid) => {
              if (sid === sessionId) cb(params);
            }),
        };
      },
      onDong(cb) {
        if (daDong) {
          cb("Kết nối CDP đã đóng");
          return boQua;
        }
        ngheDong.add(cb);
        return () => ngheDong.delete(cb);
      },
      dong() {
        try {
          ws.close();
        } catch {
          // bỏ qua
        }
        ketThuc("Đã đóng kết nối CDP");
      },
    };

    ws.onopen = () => {
      if (daDong) return;
      daMo = true;
      clearTimeout(henNoi);
      resolve(client);
    };
    ws.onmessage = (e) => {
      let tin;
      try {
        tin = JSON.parse(typeof e?.data === "string" ? e.data : String(e?.data ?? ""));
      } catch {
        return;
      }
      if (!tin || typeof tin !== "object") return;
      if (tin.id !== undefined) {
        const c = choTraLoi.get(tin.id);
        if (!c) return;
        choTraLoi.delete(tin.id);
        clearTimeout(c.hen);
        if (tin.error) c.reject(new Error(String(tin.error.message || "Lỗi CDP")));
        else c.resolve(tin.result || {});
        return;
      }
      if (typeof tin.method !== "string") return;
      const ds = nguoiNghe.get(tin.method);
      if (!ds) return;
      for (const cb of [...ds]) {
        try {
          cb(tin.params || {}, tin.sessionId || "");
        } catch (er) {
          console.error(er);
        }
      }
    };
    ws.onerror = () => {
      if (!daMo) {
        ketThuc("Không nối được CDP");
        reject(new Error("Không nối được CDP"));
      }
    };
    ws.onclose = () => {
      if (!daMo) reject(new Error("Không nối được CDP"));
      ketThuc("Kết nối CDP đã đóng");
    };
  });
}

module.exports = { noiCdp, laDiaChiCdp, DIA_CHI_CDP };
