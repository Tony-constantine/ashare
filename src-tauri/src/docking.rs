//! Read visible top-level window bounds for magnetic docking; never change a host window.
use serde::Serialize;
#[derive(Clone,Debug,Serialize)]
pub struct SnapTarget {id:String,title:String,x:i32,y:i32,width:i32,height:i32}

#[tauri::command]
pub fn get_snap_targets(window:tauri::WebviewWindow)->Result<Vec<SnapTarget>,String>{
 #[cfg(windows)]
 unsafe {
  use windows_sys::Win32::{Foundation::{HWND,LPARAM},Graphics::Dwm::{DwmGetWindowAttribute,DWMWA_CLOAKED,DWMWA_EXTENDED_FRAME_BOUNDS},
   UI::WindowsAndMessaging::{EnumWindows,GetWindowThreadProcessId,GetWindowRect,IsWindowVisible,IsIconic,GetWindowLongW,GWL_EXSTYLE,WS_EX_TOOLWINDOW,GetClassNameW,GetWindowTextW}};
  struct Context {own:HWND,pid:u32,targets:Vec<SnapTarget>}
  unsafe extern "system" fn collect(hwnd:HWND,param:LPARAM)->i32{
   let context=&mut *(param as *mut Context);
   if hwnd==context.own||IsWindowVisible(hwnd)==0||IsIconic(hwnd)!=0{return 1;}
   let mut pid=0;GetWindowThreadProcessId(hwnd,&mut pid);if pid==context.pid{return 1;}
   if GetWindowLongW(hwnd,GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW!=0{return 1;}
   let mut cloaked=0u32;
   if DwmGetWindowAttribute(hwnd,DWMWA_CLOAKED as u32,&mut cloaked as *mut _ as _,std::mem::size_of_val(&cloaked) as u32)>=0&&cloaked!=0{return 1;}
   let mut class=[0u16;128];let length=GetClassNameW(hwnd,class.as_mut_ptr(),class.len() as i32);
   let class=String::from_utf16_lossy(&class[..length.max(0) as usize]);
   if matches!(class.as_str(),"Progman"|"WorkerW"|"Shell_TrayWnd"|"Shell_SecondaryTrayWnd"|"#32768"){return 1;}
   let mut rect=std::mem::zeroed::<windows_sys::Win32::Foundation::RECT>();
   if DwmGetWindowAttribute(hwnd,DWMWA_EXTENDED_FRAME_BOUNDS as u32,&mut rect as *mut _ as _,std::mem::size_of_val(&rect) as u32)<0&&GetWindowRect(hwnd,&mut rect)==0{return 1;}
   let width=rect.right-rect.left;let height=rect.bottom-rect.top;if width<100||height<80{return 1;}
   // EnumWindows walks front-to-back. Ignore fully covered windows behind another target.
   if context.targets.iter().any(|target|target.x<=rect.left&&target.y<=rect.top&&target.x+target.width>=rect.right&&target.y+target.height>=rect.bottom){return 1;}
   let mut title=[0u16;256];let length=GetWindowTextW(hwnd,title.as_mut_ptr(),title.len() as i32);
   if length<=0{return 1;}
   context.targets.push(SnapTarget{id:(hwnd as usize).to_string(),title:String::from_utf16_lossy(&title[..length as usize]),x:rect.left,y:rect.top,width,height});
   if context.targets.len()>=128{0}else{1}
  }
  let own=window.hwnd().map_err(|error|error.to_string())?.0 as HWND;
  let mut pid=0;GetWindowThreadProcessId(own,&mut pid);
  let mut context=Context{own,pid,targets:Vec::new()};
  EnumWindows(Some(collect),&mut context as *mut _ as LPARAM);
  return Ok(context.targets);
 }
 #[cfg(not(windows))]
 {let _=window;Ok(Vec::new())}
}

/// Move from the original client grab point, including a gesture that releases
/// before IPC is serviced. No WM_NCLBUTTONDOWN/titlebar move loop is involved.
#[tauri::command]
pub async fn drag_window(window:tauri::WebviewWindow,anchor_x:f64,anchor_y:f64)->Result<(),String>{
 if !anchor_x.is_finite()||!anchor_y.is_finite()||anchor_x<0.0||anchor_y<0.0||anchor_x>10000.0||anchor_y>10000.0{return Err("Invalid drag anchor".into());}
 #[cfg(windows)]
 {
  use std::sync::atomic::{AtomicU64,Ordering};
  static GESTURE:AtomicU64=AtomicU64::new(0);
  let token=GESTURE.fetch_add(1,Ordering::SeqCst)+1;
  let handle=window.hwnd().map_err(|error|error.to_string())?.0 as usize;
  let scale=window.scale_factor().map_err(|error|error.to_string())?;
  return tauri::async_runtime::spawn_blocking(move||unsafe{
   use windows_sys::Win32::{UI::{Input::KeyboardAndMouse::{GetAsyncKeyState,VK_LBUTTON,VK_RBUTTON},
    WindowsAndMessaging::{GetCursorPos,GetSystemMetrics,SM_SWAPBUTTON,SetWindowPos,SWP_NOACTIVATE,SWP_NOZORDER,SWP_NOSIZE,IsWindowVisible,IsWindow}},Foundation::HWND};
   let hwnd=handle as HWND;
   let key=if GetSystemMetrics(SM_SWAPBUTTON)!=0{VK_RBUTTON}else{VK_LBUTTON};
   let mut previous=None;
   while GESTURE.load(Ordering::SeqCst)==token&&IsWindow(hwnd)!=0&&IsWindowVisible(hwnd)!=0{
    let mut cursor=std::mem::zeroed();if GetCursorPos(&mut cursor)==0{return Err(std::io::Error::last_os_error().to_string());}
    let position=(cursor.x-(anchor_x*scale).round() as i32,cursor.y-(anchor_y*scale).round() as i32);
    if previous!=Some(position){
     if SetWindowPos(hwnd,std::ptr::null_mut(),position.0,position.1,0,0,SWP_NOACTIVATE|SWP_NOZORDER|SWP_NOSIZE)==0{return Err(std::io::Error::last_os_error().to_string());}
     previous=Some(position);
    }
    if GetAsyncKeyState(key as i32)>=0{break;}
    std::thread::sleep(std::time::Duration::from_millis(8));
   }
   Ok(())
  }).await.map_err(|error|error.to_string())?;
 }
 #[cfg(not(windows))]
 {window.start_dragging().map_err(|error|error.to_string())}
}
