use serde::Serialize;
use sysinfo::{Disks, System};

/// Foto del sistema para el reporte de debug.
#[derive(Debug, Clone, Serialize)]
pub struct SystemInfo {
    pub os_name: String,
    pub os_version: String,
    pub kernel: String,
    pub arch: String,
    pub hostname: String,
    pub cpu_brand: String,
    pub cpu_cores: usize,
    pub cpu_usage_pct: f32,
    pub memory_total_mb: u64,
    pub memory_used_mb: u64,
    pub process_memory_mb: u64,
    pub process_cpu_pct: f32,
    pub uptime_s: u64,
    pub locale: String,
    pub timezone: String,
    pub local_time: String,
    pub disks: Vec<DiskInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiskInfo {
    pub mount: String,
    pub total_gb: f64,
    pub free_gb: f64,
}

pub fn system_info() -> SystemInfo {
    let mut sys = System::new_all();
    // El uso de CPU necesita dos lecturas separadas por un instante.
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    sys.refresh_cpu_usage();
    let pid = sysinfo::get_current_pid().ok();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let (pmem, pcpu) = pid.and_then(|p| sys.process(p)).map(|p| (p.memory() / 1_048_576, p.cpu_usage())).unwrap_or((0, 0.0));
    let disks = Disks::new_with_refreshed_list()
        .iter()
        .map(|d| DiskInfo {
            mount: d.mount_point().display().to_string(),
            total_gb: d.total_space() as f64 / 1e9,
            free_gb: d.available_space() as f64 / 1e9,
        })
        .collect();
    SystemInfo {
        os_name: System::name().unwrap_or_else(|| std::env::consts::OS.into()),
        os_version: System::long_os_version().or_else(System::os_version).unwrap_or_default(),
        kernel: System::kernel_version().unwrap_or_default(),
        arch: std::env::consts::ARCH.into(),
        hostname: System::host_name().unwrap_or_default(),
        cpu_brand: sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default(),
        cpu_cores: sys.cpus().len(),
        cpu_usage_pct: sys.global_cpu_usage(),
        memory_total_mb: sys.total_memory() / 1_048_576,
        memory_used_mb: sys.used_memory() / 1_048_576,
        process_memory_mb: pmem,
        process_cpu_pct: pcpu,
        uptime_s: System::uptime(),
        locale: sys_locale::get_locale().unwrap_or_else(|| "desconocido".into()),
        timezone: iana_time_zone::get_timezone().unwrap_or_else(|_| "desconocida".into()),
        local_time: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
        disks,
    }
}
