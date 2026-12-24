use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub const CYCLE_EVENT: &str = "app://cycle-module";
pub const STOCK_CYCLE_EVENT: &str = "app://cycle-stock";
pub const PRESENTATION_CYCLE_EVENT: &str = "app://cycle-presentation";
pub const RECOVER_DETACHED_EVENT: &str = "app://recover-detached";
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BindingStatus {
    pub key: String,
    pub registered: bool,
    pub error: Option<String>,
}
#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub bindings: Vec<BindingStatus>,
    pub toggles: u64,
    pub cycles: u64,
    pub stock_cycles: u64,
    pub presentation_cycles: u64,
}
#[derive(Default)]
pub struct ShortcutStateData(pub Mutex<ShortcutStatus>);

pub fn set_visibility(window: &WebviewWindow, visible: bool) -> tauri::Result<()> {
    super::dock_follow::set_user_hidden(!visible);
    if visible && super::dock_follow::user_presentation_allowed() {
        window.show()?;
        window.unminimize()?;
        window.set_focus()?;
    } else {
        window.hide()?;
    }
    super::emit_visibility(window, visible);
    Ok(())
}
fn visibility_target(attached: bool, user_hidden: bool) -> bool {
    attached || user_hidden
}
fn toggle_visibility(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let recovered = super::dock_follow::recover_host_binding(&window)?;
        let visible = visibility_target(recovered, super::dock_follow::user_hidden());
        if recovered {
            // The follower hides with Win32 ShowWindow(SW_HIDE), while Tao still
            // caches VISIBLE=true. Tao's show() returns early when flags have no
            // diff, so reset its cached visibility before requesting a reveal.
            // This also leaves the already-hidden HWND hidden until topmost is set.
            window.hide().map_err(|error| error.to_string())?;
            // Topmost is applied before the first visible frame, not after showing.
            window.set_always_on_top(true).map_err(|error| error.to_string())?;
            let _ = window.emit(RECOVER_DETACHED_EVENT, ());
        }
        set_visibility(&window, visible).map_err(|error| error.to_string())?;
    }
    Ok(())
}
pub fn cycle(app: &AppHandle) {
    // Do not show or focus the window: hidden mode and other apps keep their focus.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit(CYCLE_EVENT, ());
    }
}

pub fn cycle_stock(app: &AppHandle) {
    // Stock selection changes without revealing the window or stealing focus.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit(STOCK_CYCLE_EVENT, ());
    }
}

pub fn cycle_presentation(app: &AppHandle) {
    // Presentation changes without revealing the window or stealing focus.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit(PRESENTATION_CYCLE_EVENT, ());
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ShortcutAction {
    ToggleVisibility,
    CycleModule,
    CycleStock,
    CyclePresentation,
}

fn pressed_action(key: &Shortcut, state: ShortcutState) -> Option<ShortcutAction> {
    // Windows registration uses MOD_NOREPEAT, and release must not act again.
    if state != ShortcutState::Pressed {
        return None;
    }
    if key == &Shortcut::new(Some(Modifiers::ALT), Code::KeyQ) {
        Some(ShortcutAction::ToggleVisibility)
    } else if key == &Shortcut::new(Some(Modifiers::ALT), Code::KeyW) {
        Some(ShortcutAction::CycleModule)
    } else if key == &Shortcut::new(Some(Modifiers::ALT), Code::KeyE) {
        Some(ShortcutAction::CycleStock)
    } else if key == &Shortcut::new(Some(Modifiers::ALT), Code::KeyS) {
        Some(ShortcutAction::CyclePresentation)
    } else {
        None
    }
}

pub fn install(app: &AppHandle) -> tauri::Result<Vec<BindingStatus>> {
    let toggle = Shortcut::new(Some(Modifiers::ALT), Code::KeyQ);
    let cycle_key = Shortcut::new(Some(Modifiers::ALT), Code::KeyW);
    let stock_key = Shortcut::new(Some(Modifiers::ALT), Code::KeyE);
    let presentation_key = Shortcut::new(Some(Modifiers::ALT), Code::KeyS);
    app.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(
                move |app, key, event| match pressed_action(key, event.state()) {
                    Some(ShortcutAction::ToggleVisibility) => {
                        if toggle_visibility(app).is_ok() {
                            if let Ok(mut state) = app.state::<ShortcutStateData>().0.lock() {
                                state.toggles += 1;
                            }
                        }
                    }
                    Some(ShortcutAction::CycleModule) => {
                        cycle(app);
                        if let Ok(mut state) = app.state::<ShortcutStateData>().0.lock() {
                            state.cycles += 1;
                        }
                    }
                    Some(ShortcutAction::CycleStock) => {
                        cycle_stock(app);
                        if let Ok(mut state) = app.state::<ShortcutStateData>().0.lock() {
                            state.stock_cycles += 1;
                        }
                    }
                    Some(ShortcutAction::CyclePresentation) => {
                        cycle_presentation(app);
                        if let Ok(mut state) = app.state::<ShortcutStateData>().0.lock() {
                            state.presentation_cycles += 1;
                        }
                    }
                    None => {}
                },
            )
            .build(),
    )?;
    let bindings = [
        ("Alt+Q", toggle),
        ("Alt+W", cycle_key),
        ("Alt+E", stock_key),
        ("Alt+S", presentation_key),
    ]
    .into_iter()
    .map(|(name, key)| {
        let error = app
            .global_shortcut()
            .register(key)
            .err()
            .map(|error| error.to_string());
        BindingStatus {
            key: name.into(),
            registered: error.is_none(),
            error,
        }
    })
    .collect::<Vec<_>>();
    if let Ok(mut state) = app.state::<ShortcutStateData>().0.lock() {
        state.bindings = bindings.clone();
    }
    Ok(bindings)
}
#[tauri::command]
pub fn get_shortcut_status(app: AppHandle) -> Result<serde_json::Value, String> {
    let state = app
        .state::<ShortcutStateData>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let visible = app
        .get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false))
        .unwrap_or(false);
    Ok(
        serde_json::json!({"status":state,"visible":visible,"userVisible":!super::dock_follow::user_hidden()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attached_alt_q_always_recovers_visible_while_free_alt_q_still_toggles() {
        assert!(visibility_target(true, false));
        assert!(visibility_target(true, true));
        assert!(!visibility_target(false, false));
        assert!(visibility_target(false, true));
    }

    #[test]
    fn alt_e_routes_stock_cycle_only_on_press() {
        let stock = Shortcut::new(Some(Modifiers::ALT), Code::KeyE);
        assert_eq!(
            pressed_action(&stock, ShortcutState::Pressed),
            Some(ShortcutAction::CycleStock)
        );
        assert_eq!(pressed_action(&stock, ShortcutState::Released), None);
        let module = Shortcut::new(Some(Modifiers::ALT), Code::KeyW);
        assert_eq!(
            pressed_action(&module, ShortcutState::Pressed),
            Some(ShortcutAction::CycleModule)
        );
        let toggle = Shortcut::new(Some(Modifiers::ALT), Code::KeyQ);
        assert_eq!(
            pressed_action(&toggle, ShortcutState::Pressed),
            Some(ShortcutAction::ToggleVisibility)
        );
    }

    #[test]
    fn alt_s_routes_presentation_cycle_only_on_press() {
        let presentation = Shortcut::new(Some(Modifiers::ALT), Code::KeyS);
        assert_eq!(
            pressed_action(&presentation, ShortcutState::Pressed),
            Some(ShortcutAction::CyclePresentation)
        );
        assert_eq!(pressed_action(&presentation, ShortcutState::Released), None);
        let plain = Shortcut::new(None, Code::KeyS);
        assert_eq!(pressed_action(&plain, ShortcutState::Pressed), None);
        let previous = Shortcut::new(Some(Modifiers::ALT), Code::KeyT);
        assert_eq!(pressed_action(&previous, ShortcutState::Pressed), None);
    }

    #[test]
    fn presentation_cycles_are_independent_and_serialized_for_diagnostics() {
        let status = ShortcutStatus {
            cycles: 2,
            stock_cycles: 3,
            presentation_cycles: 4,
            ..ShortcutStatus::default()
        };
        let value = serde_json::to_value(status).unwrap();
        assert_eq!(value["cycles"], 2);
        assert_eq!(value["stockCycles"], 3);
        assert_eq!(value["presentationCycles"], 4);
        assert_eq!(PRESENTATION_CYCLE_EVENT, "app://cycle-presentation");
    }

    #[test]
    fn stock_cycle_statistics_are_independent_and_serialized_for_diagnostics() {
        let status = ShortcutStatus {
            cycles: 2,
            stock_cycles: 3,
            ..ShortcutStatus::default()
        };
        let value = serde_json::to_value(status).unwrap();
        assert_eq!(value["cycles"], 2);
        assert_eq!(value["stockCycles"], 3);
        assert_eq!(STOCK_CYCLE_EVENT, "app://cycle-stock");
    }
}
