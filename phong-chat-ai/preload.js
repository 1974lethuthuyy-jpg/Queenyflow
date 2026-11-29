const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  docDuLieu: () => ipcRenderer.invoke("du-lieu:doc"),
  luuDuLieu: (d) => ipcRenderer.invoke("du-lieu:luu", d),
  hoi: (id, prompt, maYeuCau) => ipcRenderer.invoke("ai:hoi", { id, prompt, maYeuCau }),
  dung: (maYeuCau) => ipcRenderer.invoke("ai:dung", maYeuCau),
  kiemTra: (id) => ipcRenderer.invoke("ai:kiem-tra", id),
  caiDat: (id) => ipcRenderer.invoke("ai:cai-dat", id),
  dangNhap: (id) => ipcRenderer.invoke("ai:dang-nhap", id),
  macDinh: (id) => ipcRenderer.invoke("ai:mac-dinh", id),
  nenTang: process.platform,
});
