fn load_dotenv() {
    let env_path = std::path::Path::new("..").join(".env");
    println!("cargo:rerun-if-changed={}", env_path.display());
    let Ok(contents) = std::fs::read_to_string(&env_path) else {
        return;
    };
    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim().trim_matches('"').trim_matches('\'');
        if !key.is_empty() && std::env::var_os(key).is_none() {
            println!("cargo:rustc-env={key}={val}");
        }
    }
}

fn main() {
    load_dotenv();
    tauri_build::build()
}
