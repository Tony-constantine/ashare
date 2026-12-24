mod commands;
mod providers;
mod storage;
mod shortcuts;
mod docking;
mod dock_follow;

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, Runtime,
};

/// Event the frontend uses to pause and resume background polling.
///
/// Closing this app only hides the window, and `document.visibilityState` is not
/// a dependable signal for that under WebView2. Emitting the real transition
/// makes the pause deterministic: a hidden orb stops requesting quotes and stops
/// spawning the Codex CLI instead of polling for nobody.
const VISIBILITY_EVENT: &str = "app://visibility";

/// Generic over the emitter because the tray handler holds a `WebviewWindow`
/// while the window-event handler holds a `Window`; both can carry the event.
fn emit_visibility<R: Runtime, E: Emitter<R>>(target: &E, visible: bool) {
    // A failed emit only costs one stale poll cycle; never abort the window op.
    let _ = target.emit(VISIBILITY_EVENT, visible);
}

/// DOM mouse events can report buttons=0 after Windows takes over a window drag.
/// Read physical button state and the same native region used for hit testing.
#[tauri::command]
fn get_pointer_state(window:tauri::WebviewWindow)->Result<serde_json::Value,String>{
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::{Graphics::Gdi::{CreateRectRgn,DeleteObject,GetWindowRgn,PtInRegion,ScreenToClient},
            UI::{Input::KeyboardAndMouse::{GetAsyncKeyState,VK_LBUTTON,VK_RBUTTON},
                WindowsAndMessaging::{GetCursorPos,GetClientRect,GetSystemMetrics,SM_SWAPBUTTON}}};
        let hwnd=window.hwnd().map_err(|e|e.to_string())?;
        let mut point=std::mem::zeroed();
        if GetCursorPos(&mut point)==0 || ScreenToClient(hwnd.0 as _,&mut point)==0 {return Err(std::io::Error::last_os_error().to_string());}
        let key=if GetSystemMetrics(SM_SWAPBUTTON)!=0 {VK_RBUTTON}else{VK_LBUTTON};
        let pressed=GetAsyncKeyState(key as i32)<0;
        let region=CreateRectRgn(0,0,0,0);
        if region.is_null(){return Err(std::io::Error::last_os_error().to_string());}
        let kind=GetWindowRgn(hwnd.0 as _,region);
        let inside=if kind>0 {PtInRegion(region,point.x,point.y)!=0}else{
            let mut client=std::mem::zeroed();GetClientRect(hwnd.0 as _,&mut client);
            point.x>=0&&point.y>=0&&point.x<client.right&&point.y<client.bottom
        };
        DeleteObject(region);
        return Ok(serde_json::json!({"pressed":pressed,"inside":inside}));
    }
    #[cfg(not(windows))]
    { let _=window; Ok(serde_json::Value::Null) }
}

/// Update physical position and size together: no intermediate resize-then-move frame.
#[tauri::command]
fn set_window_bounds(window: tauri::WebviewWindow, x: i32, y: i32, width: i32, height: i32) -> Result<(), String> {
    if width < 64 || height < 64 { return Err("Invalid window bounds".into()); }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        // SAFETY: hwnd belongs to this live Tauri window; physical bounds are validated above.
        let result = unsafe { SetWindowPos(hwnd.0 as _, std::ptr::null_mut(), x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER) };
        if result == 0 { return Err(std::io::Error::last_os_error().to_string()); }
    }
    #[cfg(not(windows))]
    {
        window.set_size(tauri::PhysicalSize::new(width as u32, height as u32)).map_err(|e| e.to_string())?;
        window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Clip the fixed canvas outside the visible card, including its native hit-test area.
#[tauri::command]
fn set_window_region(window: tauri::WebviewWindow, x:i32, y:i32, width:i32, height:i32) -> Result<(),String> {
    if x<0 || y<0 || width<1 || height<1 { return Err("Invalid window region".into()); }
    #[cfg(windows)]
    {
        use windows_sys::Win32::Graphics::Gdi::{CreateRectRgn,DeleteObject,SetWindowRgn};
        let hwnd=window.hwnd().map_err(|e|e.to_string())?;
        // SAFETY: region bounds refer to this live frameless window. On success
        // Windows owns the HRGN; on failure we release it ourselves.
        unsafe {
            let region=CreateRectRgn(x,y,x+width,y+height);
            if region.is_null() { return Err(std::io::Error::last_os_error().to_string()); }
            if SetWindowRgn(hwnd.0 as _,region,1)==0 {
                DeleteObject(region);
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
    }
    #[cfg(not(windows))]
    { let _ = window; }
    Ok(())
}

#[tauri::command]
fn report_startup_probe(text: String, url: String, metrics:Option<serde_json::Value>) -> Result<(), String> {
    if let Some(path) = std::env::var_os("ASHARE_DOCK_REPORT").or_else(||std::env::var_os("ASHARE_TRANSITION_REPORT")).or_else(||std::env::var_os("ASHARE_STARTUP_REPORT")).or_else(||std::env::var_os("ASHARE_SHORTCUT_REPORT")) {
        let report = serde_json::json!({ "text": text, "url": url, "production": !tauri::is_dev(), "metrics":metrics });
        std::fs::write(path, report.to_string()).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_canvas_probe(window:tauri::WebviewWindow)->Result<serde_json::Value,String>{
    if std::env::var_os("ASHARE_DOCK_REPORT").is_none()&&std::env::var_os("ASHARE_TRANSITION_REPORT").is_none()&&std::env::var_os("ASHARE_SHORTCUT_REPORT").is_none(){return Err("Probe disabled".into());}
    let position=window.outer_position().map_err(|e|e.to_string())?;
    let size=window.outer_size().map_err(|e|e.to_string())?;
    #[cfg(windows)]
    let (region_bounds,outside_hit)=unsafe {
        use windows_sys::Win32::Graphics::Gdi::{CreateRectRgn,GetWindowRgn,GetRgnBox,PtInRegion,DeleteObject};
        let region=CreateRectRgn(0,0,0,0);
        if region.is_null(){return Err("Could not inspect region".into());}
        let hwnd=window.hwnd().map_err(|e|e.to_string())?;
        GetWindowRgn(hwnd.0 as _,region);
        let mut rect=std::mem::zeroed();GetRgnBox(region,&mut rect);
        let region_bounds=[rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top];
        let outside_hit=PtInRegion(region,rect.left-1,rect.top-1)!=0;
        DeleteObject(region);
        (region_bounds,outside_hit)
    };
    #[cfg(not(windows))]
    let (region_bounds,outside_hit)=([0i32;4],false);
    #[cfg(windows)]
    let native=unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowRect,GetClientRect,IsIconic,IsWindowVisible,GetWindowLongW,GWL_STYLE,GWL_EXSTYLE,WS_EX_TOPMOST};
        let hwnd=window.hwnd().map_err(|e|e.to_string())?;
        let mut outer=std::mem::zeroed();let mut client=std::mem::zeroed();
        GetWindowRect(hwnd.0 as _,&mut outer);GetClientRect(hwnd.0 as _,&mut client);
        serde_json::json!({"rect":[outer.left,outer.top,outer.right-outer.left,outer.bottom-outer.top],
            "client":[client.right-client.left,client.bottom-client.top],"minimized":IsIconic(hwnd.0 as _)!=0,
            "visible":IsWindowVisible(hwnd.0 as _)!=0,"style":GetWindowLongW(hwnd.0 as _,GWL_STYLE),
            "topmost":GetWindowLongW(hwnd.0 as _,GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0})
    };
    #[cfg(not(windows))]
    let native=serde_json::Value::Null;
    Ok(serde_json::json!({"bounds":[position.x,position.y,size.width,size.height],"region":region_bounds,"outsideHit":outside_hit,"native":native}))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = shortcuts::set_visibility(&window,true);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // Quote source circuit breaker and request counters, shared by polling
        // and by the name probes in add/import.
        .manage(shortcuts::ShortcutStateData::default())
        .manage(providers::stocks::QuoteSourceState::default())
        .manage(providers::stocks::intraday::IntradayState::default())
        .setup(|app| {
            storage::init(&app.handle())?;
            let bindings=shortcuts::install(app.handle())?;
            let show = MenuItem::with_id(app, "show", "显示面板（Alt+Q 隐藏/显示）", true, None::<&str>)?;
            let cycle = MenuItem::with_id(app,"cycle","切换 Codex / 股票（Alt+W）",true,None::<&str>)?;
            let failed=bindings.iter().filter(|binding|!binding.registered).map(|binding|binding.key.as_str()).collect::<Vec<_>>();
            let label=if failed.is_empty(){"全局快捷键已启用".to_string()}else{format!("快捷键注册失败/被占用：{}",failed.join("、"))};
            let status=MenuItem::with_id(app,"shortcut-status",label,false,None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &cycle, &status, &quit])?;
            TrayIconBuilder::new()
                .icon(
                    app.default_window_icon()
                        .cloned()
                        .ok_or("application icon is missing")?,
                )
                .menu(&menu)
                .tooltip("Ashare Codex Dot")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = shortcuts::set_visibility(&window,true);
                        }
                    }
                    "cycle" => shortcuts::cycle(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if std::env::var_os("ASHARE_DOCK_REPORT").is_some()
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let _=webview.eval(include_str!("../../scripts/probe-docking.js"));
            } else if std::env::var_os("ASHARE_SHORTCUT_REPORT").is_some()
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let _=webview.eval(include_str!("../../scripts/probe-shortcuts.js"));
            } else if std::env::var_os("ASHARE_TRANSITION_REPORT").is_some()
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let _ = webview.eval(include_str!("../../scripts/probe-transition.js"));
            } else if std::env::var_os("ASHARE_STARTUP_REPORT").is_some()
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let _ = webview.eval(r#"setTimeout(() => {
                    const card = document.querySelector('.is-expanded .app-card, .is-compact .app-orb');
                    window.__TAURI_INTERNALS__.invoke('report_startup_probe', {
                        text: card ? card.innerText : '', url: location.href
                    });
                }, 1000);"#);
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                dock_follow::set_user_hidden(true);
                let _ = window.hide();
                emit_visibility(window, false);
            }
        })
        .invoke_handler(tauri::generate_handler![
            report_startup_probe,
            shortcuts::get_shortcut_status,
            set_window_bounds,
            get_pointer_state,
            docking::get_snap_targets,
            docking::drag_window,
            dock_follow::configure_dock_follow,
            dock_follow::query_dock_host,
            set_window_region,
            get_canvas_probe,
            commands::codex::get_codex_snapshot,
            commands::stocks::get_market_phase,
            commands::stocks::get_stock_quotes,
            commands::stocks::get_stock_trends,
            commands::stocks::get_quote_source_report,
            commands::stocks::list_watch_stocks,
            commands::stocks::add_watch_stock,
            commands::stocks::remove_watch_stock,
            commands::stocks::reorder_watch_stocks,
            commands::stocks::import_watch_stocks,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Ashare Codex Dot");
}

#[cfg(all(test, not(debug_assertions)))]
mod release_asset_tests {
    #[test]
    fn release_loads_embedded_frontend_without_dev_server() {
        assert!(!tauri::is_dev(), "Release is loading devUrl instead of embedded frontend assets");
        let context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let assets = context.assets();
        let html = assets.get(&"index.html".into()).expect("Release must embed index.html");
        let html = std::str::from_utf8(&html).unwrap();
        assert!(html.contains("id=\"root\""));
        let bundled: Vec<_> = assets.iter().map(|(key, _)| key.to_string()).collect();
        assert!(bundled.iter().any(|key| key.ends_with(".js")), "Release must embed JavaScript");
        assert!(bundled.iter().any(|key| key.ends_with(".css")), "Release must embed styles");
    }
}
