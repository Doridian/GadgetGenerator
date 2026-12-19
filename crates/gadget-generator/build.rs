//! The Windows executable gets the port's icon (`res/icon.ico`,
//! `tools/make-icon.py`), when it's built on Windows. The browser build's
//! storage and start form (`src/web.ts`) is compiled by tsc to
//! `src/web.js`, which `src/web.rs` binds, when building for wasm32
//! (`docs/web.md`). Native builds don't need node.

fn main() {
    println!("cargo:rerun-if-changed=res/icon.ico");
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("res/icon.ico");
        res.compile().expect("the icon resource");
    }
    println!("cargo:rerun-if-changed=src/web.ts");
    println!("cargo:rerun-if-changed=tsconfig.json");
    println!("cargo:rerun-if-changed=../../tsconfig.base.json");
    println!("cargo:rerun-if-env-changed=TSC");
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        tsc();
    }
}

/// Runs tsc on this crate's `tsconfig.json`: `$TSC`, else the one `npm ci`
/// installs in the repository's `node_modules`, else `tsc` on the PATH.
fn tsc() {
    let dir = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let local = dir
        .join("../../node_modules/.bin")
        .join(if cfg!(windows) { "tsc.cmd" } else { "tsc" });
    let tsc = std::env::var_os("TSC").map_or_else(
        || if local.exists() { local } else { "tsc".into() },
        std::path::PathBuf::from,
    );
    match std::process::Command::new(&tsc).arg("-p").arg(&dir).status() {
        Ok(s) if s.success() => {}
        Ok(s) => panic!("{} -p {} failed ({s})", tsc.display(), dir.display()),
        Err(e) => panic!(
            "the browser build needs the TypeScript compiler: run `npm ci` in the repository's root ({}: {e})",
            tsc.display()
        ),
    }
}
