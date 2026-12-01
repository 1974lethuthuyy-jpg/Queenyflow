# nhac-windows.ps1 -- Xom Tro AI: doc va dieu khien cac phien phat media cua Windows (Global System Media Transport
# Controls, GSMTC) de tam dung / chuyen bai nhac dang phat tren Chrome / Coc Coc ngay trong app.
#
# CHI DUNG KY TU ASCII: Windows PowerShell 5.1 doc file .ps1 khong co BOM theo bang ma ANSI, chu co dau se hong.
# Moi chu tieng Viet nam o giao dien; file nay chi tra ma loi.
#
# App (nhac-windows.js) goi bang duong dan tuyet doi, cua so an:
#   %SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoLogo -NoProfile -NonInteractive
#     -ExecutionPolicy Bypass -File <thu muc cai>\resources\nhac-windows.ps1
# "-ExecutionPolicy Bypass" chi ap cho phien nay va KHONG thang Group Policy: may bi chinh sach chan script thi file
# nay khong chay, app bao "chinh sach chan" va tat tinh nang. File nay khong tai gi tu mang, khong chay chuoi lenh dong.
#
# stdin : moi dong mot JSON.
#   lenh   : {"id":7,"lenh":"phat|tam-dung|doi|tiep|lui","phien":"<AUMID>"}
#            {"id":8,"lenh":"tam-dung-het","chiId":["<AUMID>",...]}  -- MOT vong; app tu lap (toi da 3 vong)
#   dieu khien: {"lenh":"nghi"} {"lenh":"tiep-tuc"} {"lenh":"nhip","ms":1000} {"lenh":"dat-lai"} {"lenh":"thoat"}
# stdout: moi dong mot JSON CHI GOM ASCII (ky tu ngoai 0x20-0x7E doi thanh \uXXXX), truong "t":
#   san-sang | trang-thai | anh | ket-qua | loi | song | khong-ho-tro (sau khong-ho-tro thi tu thoat)
# Het stdin (app da dong hoac da chet) hoac stdout bi dong -> thoat, khong de lai tien trinh mo coi.
param([int]$NhipMs = 1000)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# ---------------------------------------------------------------- 1. moi truong
# Hai kiem tra dau CHI dung cu phap duoc phep trong Constrained Language (khong goi .NET): in thang mot dong JSON
# ASCII roi thoat, de app bao dung ly do thay vi coi la "sap". Khong tim cach vuot qua che do nay.
$cheDo = [string]$ExecutionContext.SessionState.LanguageMode
if ($cheDo -ne 'FullLanguage') {
  '{"t":"khong-ho-tro","ma":"ngon-ngu-han-che","chiTiet":"' + ($cheDo -replace '[^A-Za-z]', '') + '"}'
  exit 2
}
if ($PSVersionTable.PSEdition -eq 'Core') {
  '{"t":"khong-ho-tro","ma":"powershell-core","chiTiet":""}'
  exit 2
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $utf8 } catch { }
$script:out = [Console]::Out
# Windows PowerShell 5.1: mang boc PSObject bi ConvertTo-Json ghi thanh {"value":[...],"Count":n}.
try { Remove-TypeData -TypeName System.Array -ErrorAction SilentlyContinue } catch { }
$script:lucGui = [DateTime]::UtcNow

function Gui($o) {
  $j = ConvertTo-Json -InputObject $o -Compress -Depth 6
  $j = [regex]::Replace($j, '[^\x20-\x7E]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  try {
    $script:out.WriteLine($j)
    $script:out.Flush()
  } catch {
    exit 0 # stdout da dong: app khong con nghe nua
  }
  $script:lucGui = [DateTime]::UtcNow
}

function Thoat([string]$ma, [string]$chiTiet, [int]$maThoat) {
  Gui ([ordered]@{ t = 'khong-ho-tro'; ma = $ma; chiTiet = $chiTiet })
  exit $maThoat
}

function Cat([string]$s, [int]$toiDa) {
  if ($null -eq $s) { return '' }
  if ($s.Length -gt $toiDa) { return $s.Substring(0, $toiDa) }
  return $s
}

$build = [Environment]::OSVersion.Version.Build
if ($build -lt 17763) { Thoat 'windows-cu' ('build ' + $build) 2 }

# ---------------------------------------------------------------- 2. nap kieu WinRT, cau IAsyncOperation -> Task
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $tQuanLy = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $tThuocTinh = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
  $asTaskMo = $null
  foreach ($m in [System.WindowsRuntimeSystemExtensions].GetMethods()) {
    if ($m.Name -eq 'AsTask' -and $m.IsGenericMethodDefinition -and $m.GetParameters().Count -eq 1 -and
      $m.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1') { $asTaskMo = $m; break }
  }
  if ($null -eq $asTaskMo) { throw 'AsTask' }
} catch { Thoat 'khong-co-api' (Cat ([string]$_.Exception.Message) 300) 3 }

# Anh bia la phan phu: nap kieu luong loi thi chi bo anh, khong tat ca tinh nang.
$tLuong = $null
try { $tLuong = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] } catch { }

$asTaskTheoKieu = @{}
# Cho mot IAsyncOperation<T> CO HAN GIO: dich vu NPSMSvc co the treo (RequestAsync khong bao gio xong).
function Doi($thaoTac, [Type]$kieu, [int]$ms = 2500) {
  $mo = $asTaskTheoKieu[$kieu]
  if ($null -eq $mo) { $mo = $asTaskMo.MakeGenericMethod($kieu); $asTaskTheoKieu[$kieu] = $mo }
  $task = $mo.Invoke($null, @($thaoTac))
  if (-not $task.Wait($ms)) { throw (New-Object System.TimeoutException('het-gio')) }
  return $task.Result
}

$script:ql = $null
function LayQuanLy {
  if ($null -eq $script:ql) { $script:ql = Doi ($tQuanLy::RequestAsync()) $tQuanLy 5000 }
  return $script:ql
}

# ---------------------------------------------------------------- 3. doc trang thai (PowerShell khong nhan duoc su kien WinRT)
$GIOI_HAN_ANH = 600KB
function DocAnh($thuocTinh) {
  if ($null -eq $tLuong) { return $null }
  $ref = $thuocTinh.Thumbnail
  if ($null -eq $ref) { return $null }
  $luong = Doi ($ref.OpenReadAsync()) $tLuong 2500
  try {
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($luong)
    $ms = New-Object System.IO.MemoryStream
    $dem = New-Object byte[] 65536
    while ($true) {
      $n = $net.Read($dem, 0, $dem.Length)
      if ($n -le 0) { break }
      $ms.Write($dem, 0, $n)
      if ($ms.Length -gt $GIOI_HAN_ANH) { return $null }
    }
    if ($ms.Length -eq 0) { return $null }
    $kieu = ''
    try { $kieu = [string]$luong.ContentType } catch { }
    if ($kieu -notmatch '^image/(png|jpeg|gif|bmp|webp)$') { $kieu = 'image/png' }
    return [ordered]@{ mime = $kieu; b64 = [Convert]::ToBase64String($ms.ToArray()) }
  } finally {
    try { $luong.Dispose() } catch { }
  }
}

$script:cu = ''
$script:khoaAnh = @{}   # AUMID -> "tieu de|nghe si" lan doc anh gan nhat
$script:docLaiAnh = @{} # AUMID -> so lan con thu doc anh (anh bia thuong den cham hon tieu de)

function Quet {
  $ql = LayQuanLy
  $hienTai = ''
  try {
    $h = $ql.GetCurrentSession()
    if ($null -ne $h) { $hienTai = [string]$h.SourceAppUserModelId }
  } catch { }
  $ds = New-Object System.Collections.Generic.List[object]
  $thay = @{}
  foreach ($s in $ql.GetSessions()) {
    try {
      $id = [string]$s.SourceAppUserModelId
      if ($id.Length -eq 0 -or $id.Length -gt 512 -or $thay.ContainsKey($id)) { continue }
      $thay[$id] = $true
      $pi = $s.GetPlaybackInfo()
      $c = $pi.Controls
      $tt = $null
      try { $tt = Doi ($s.TryGetMediaPropertiesAsync()) $tThuocTinh 1500 } catch { }
      $tieuDe = ''; $ngheSi = ''; $album = ''
      if ($null -ne $tt) {
        $tieuDe = Cat ([string]$tt.Title) 500
        $ngheSi = Cat ([string]$tt.Artist) 300
        $album = Cat ([string]$tt.AlbumTitle) 300
      }
      $ds.Add([ordered]@{
          id = $id; tieuDe = $tieuDe; ngheSi = $ngheSi; album = $album
          trangThai = [string]$pi.PlaybackStatus
          phat = [bool]$c.IsPlayEnabled; dung = [bool]$c.IsPauseEnabled
          tiep = [bool]$c.IsNextEnabled; lui = [bool]$c.IsPreviousEnabled
          hienTai = ($id -eq $hienTai)
        })
      $khoa = $tieuDe + '|' + $ngheSi
      if ($script:khoaAnh[$id] -ne $khoa) { $script:khoaAnh[$id] = $khoa; $script:docLaiAnh[$id] = 3 }
      if ($null -ne $tt -and $script:docLaiAnh[$id] -gt 0) {
        $script:docLaiAnh[$id] = $script:docLaiAnh[$id] - 1
        $anh = $null
        try { $anh = DocAnh $tt } catch { }
        if ($null -ne $anh) {
          $script:docLaiAnh[$id] = 0
          Gui ([ordered]@{ t = 'anh'; id = $id; tieuDe = $tieuDe; ngheSi = $ngheSi; mime = $anh.mime; b64 = $anh.b64 })
        }
      }
    } catch { } # phien vua dong giua chung: bo qua, lan quet sau se dung
  }
  foreach ($k in @($script:khoaAnh.Keys)) {
    if (-not $thay.ContainsKey($k)) { $script:khoaAnh.Remove($k); $script:docLaiAnh.Remove($k) }
  }
  $mang = $ds.ToArray()
  $j = ConvertTo-Json -InputObject $mang -Compress -Depth 4
  if ($j -ne $script:cu) {
    $script:cu = $j
    Gui ([ordered]@{ t = 'trang-thai'; phien = $mang })
  }
}

# ---------------------------------------------------------------- 4. lenh (danh sach trang; app da loc mot lan)
function ThucHien($lenh) {
  $ten = [string]$lenh.lenh
  $kq = [ordered]@{ t = 'ket-qua'; id = $lenh.id; ok = $false; loi = $null }
  try {
    $dsPhien = @((LayQuanLy).GetSessions())
    if ($ten -eq 'tam-dung-het') {
      # Mot vong: dung moi phien dang Playing trong chiId. Chrome chi co MOT phien cho moi tab nen dung xong co the co
      # tab khac noi len thay; app cho 500 ms roi gui lai lenh nay (toi da 3 vong).
      $chiId = @($lenh.chiId | ForEach-Object { [string]$_ })
      $so = 0
      foreach ($s in $dsPhien) {
        $id = [string]$s.SourceAppUserModelId
        if (($chiId -contains $id) -and ([string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Playing')) {
          if (Doi ($s.TryPauseAsync()) ([bool])) { $so++ }
        }
      }
      $kq.ok = $true
      $kq.soDung = $so
    } else {
      $s = $null
      foreach ($x in $dsPhien) {
        if ([string]$x.SourceAppUserModelId -eq [string]$lenh.phien) { $s = $x; break }
      }
      if ($null -eq $s) {
        $kq.loi = 'khong-thay-phien'
      } else {
        $ok = $false
        switch ($ten) {
          'phat' { $ok = Doi ($s.TryPlayAsync()) ([bool]) }
          'tam-dung' { $ok = Doi ($s.TryPauseAsync()) ([bool]) }
          'doi' {
            # Chrome xu ly Play / Pause / Next / Previous / Stop; nut dao chieu do Windows quy doi, nen thu sau cung.
            if ([string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Playing') { $ok = Doi ($s.TryPauseAsync()) ([bool]) }
            else { $ok = Doi ($s.TryPlayAsync()) ([bool]) }
            if (-not $ok) { $ok = Doi ($s.TryTogglePlayPauseAsync()) ([bool]) }
          }
          'tiep' { $ok = Doi ($s.TrySkipNextAsync()) ([bool]) }
          'lui' { $ok = Doi ($s.TrySkipPreviousAsync()) ([bool]) }
          default { $kq.loi = 'lenh-la' }
        }
        $kq.ok = [bool]$ok
        if (-not $ok -and $null -eq $kq.loi) { $kq.loi = 'phien-tu-choi' }
      }
    }
  } catch {
    $kq.ok = $false
    $kq.loi = Cat ([string]$_.Exception.Message) 200
    $script:ql = $null
  }
  Gui $kq
}

# ---------------------------------------------------------------- 5. vong lap: lenh tu stdin + quet theo nhip
try { $null = LayQuanLy } catch { Thoat 'dich-vu-khong-tra-loi' (Cat ([string]$_.Exception.Message) 300) 4 }
Gui ([ordered]@{ t = 'san-sang'; pid = $PID; ps = [string]$PSVersionTable.PSVersion; build = $build; anh = ($null -ne $tLuong) })

# KHONG dung [Console]::In.ReadLineAsync(): reader cua Console.In chay dong bo (chan ca vong lap).
$vao = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$cho = $vao.ReadLineAsync()
$nghi = $false
$hen = [DateTime]::UtcNow
$SONG_MS = 10000 # dang quet ma lau khong gui gi: gui "song" de app biet script con chay (khong treo)
while ($true) {
  if ($nghi) { $conLai = -1 } else { $conLai = [int][Math]::Max(0, ($hen - [DateTime]::UtcNow).TotalMilliseconds) }
  $coDong = $false
  try { $coDong = $cho.Wait($conLai) } catch { break }
  if ($coDong) {
    $dong = $cho.Result
    if ($null -eq $dong) { break } # het stdin = app da dong / da chet -> thoat theo, khong mo coi
    $cho = $vao.ReadLineAsync()
    $lenh = $null
    try { $lenh = ConvertFrom-Json $dong } catch { continue }
    if ($null -eq $lenh) { continue }
    $ten = [string]$lenh.lenh
    if ($ten -eq 'thoat') { break }
    elseif ($ten -eq 'nghi') { $nghi = $true }
    elseif ($ten -eq 'tiep-tuc') { $nghi = $false; $hen = [DateTime]::UtcNow; $script:lucGui = [DateTime]::UtcNow }
    elseif ($ten -eq 'nhip') { try { $NhipMs = [int][Math]::Min(10000, [Math]::Max(500, [int]$lenh.ms)) } catch { } }
    elseif ($ten -eq 'dat-lai') { $script:ql = $null; $script:cu = ''; $hen = [DateTime]::UtcNow }
    elseif ($ten.Length -gt 0) {
      ThucHien $lenh
      if (-not $nghi) { $hen = [DateTime]::UtcNow.AddMilliseconds(300) } # doc lai ngay sau lenh
    }
    continue
  }
  try { Quet } catch {
    $script:ql = $null
    Gui ([ordered]@{ t = 'loi'; ma = 'quet'; chiTiet = (Cat ([string]$_.Exception.Message) 300) })
  }
  if (([DateTime]::UtcNow - $script:lucGui).TotalMilliseconds -ge $SONG_MS) { Gui ([ordered]@{ t = 'song' }) }
  $hen = [DateTime]::UtcNow.AddMilliseconds($NhipMs)
}
try { $vao.Dispose() } catch { }
exit 0
