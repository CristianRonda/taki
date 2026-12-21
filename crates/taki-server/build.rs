// Guarda el commit de git en el binario para que salga en los reportes.
fn main() {
    let commit = std::process::Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_else(|| "sin-git".into());
    println!("cargo:rustc-env=TAKI_GIT_COMMIT={}", std::env::var("TAKI_GIT_COMMIT").unwrap_or(commit));
    println!("cargo:rerun-if-env-changed=TAKI_GIT_COMMIT");
    // HEAD casi nunca cambia ("ref: refs/heads/main"): un commit o un pull mueven
    // el archivo de la rama. Sin vigilarlo, el reporte mostraba un commit viejo.
    println!("cargo:rerun-if-changed=../../.git/HEAD");
    if let Some(branch) =
        std::fs::read_to_string("../../.git/HEAD").ok().and_then(|h| h.strip_prefix("ref: ").map(|r| r.trim().to_string()))
    {
        println!("cargo:rerun-if-changed=../../.git/{branch}");
    }
    println!("cargo:rerun-if-changed=../../.git/packed-refs");
}
