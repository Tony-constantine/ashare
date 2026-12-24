fn main() {
    // Release executables must never depend on the Vite development server.
    if std::env::var("PROFILE").as_deref() == Ok("release") && tauri_build::is_dev() {
        panic!("Release requires embedded assets. Run npm run desktop:build or cargo build --release --features custom-protocol after npm run build.");
    }
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
