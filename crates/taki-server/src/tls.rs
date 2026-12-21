//! HTTPS con certificado propio. Los navegadores solo dejan usar el micrófono
//! en páginas seguras, así que el celular de quien canta entra por aquí.
//! El certificado es autofirmado: la primera vez el celular avisa que «no es
//! privado» y hay que tocar «Continuar» (la TV lo explica).

use std::path::Path;

/// Certificado y llave en PEM. Se regenera si cambió la IP de la compu.
pub fn ensure_cert(dir: &Path, hosts: &[String]) -> anyhow::Result<(Vec<u8>, Vec<u8>)> {
    std::fs::create_dir_all(dir)?;
    let (cert, key, saved) = (dir.join("cert.pem"), dir.join("key.pem"), dir.join("hosts.txt"));
    let want = hosts.join(",");
    if cert.is_file() && key.is_file() && std::fs::read_to_string(&saved).ok().as_deref() == Some(want.as_str()) {
        return Ok((std::fs::read(&cert)?, std::fs::read(&key)?));
    }
    let ck = rcgen::generate_simple_self_signed(hosts.to_vec())?;
    let (c, k) = (ck.cert.pem(), ck.key_pair.serialize_pem());
    std::fs::write(&cert, &c)?;
    std::fs::write(&key, &k)?;
    std::fs::write(&saved, &want)?;
    tracing::info!(hosts = %want, "certificado HTTPS nuevo");
    Ok((c.into_bytes(), k.into_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reuses_the_cert_until_the_ip_changes() {
        let d = tempfile::tempdir().unwrap();
        let a = ensure_cert(d.path(), &["localhost".into(), "192.168.1.5".into()]).unwrap();
        let b = ensure_cert(d.path(), &["localhost".into(), "192.168.1.5".into()]).unwrap();
        assert_eq!(a, b);
        let c = ensure_cert(d.path(), &["localhost".into(), "192.168.1.9".into()]).unwrap();
        assert_ne!(a.0, c.0);
        assert!(String::from_utf8(c.0).unwrap().starts_with("-----BEGIN CERTIFICATE-----"));
    }
}
