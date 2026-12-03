use rquickjs::{
    loader::{Loader, Resolver},
    Context, Ctx, Error, Function, Module, Object, Runtime, Value,
};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const RUNTIME_SHIM: &str = include_str!("runtime.js");

const CLOUDFLARE_WORKERS_MOD: &str = "export const DurableObject = globalThis.DurableObject; export default { DurableObject };";

struct FsResolver;

impl Resolver for FsResolver {
    fn resolve<'js>(&mut self, _ctx: &Ctx<'js>, base: &str, name: &str) -> rquickjs::Result<String> {
        if name == "cloudflare:workers" {
            return Ok("cloudflare:workers".to_string());
        }
        let candidate = if name.starts_with('/') {
            PathBuf::from(name)
        } else {
            let base_dir = Path::new(base).parent().unwrap_or_else(|| Path::new("."));
            base_dir.join(name)
        };
        if candidate.exists() {
            return Ok(candidate.to_string_lossy().into_owned());
        }
        for ext in ["mjs", "js"] {
            let with_ext = candidate.with_extension(ext);
            if with_ext.exists() {
                return Ok(with_ext.to_string_lossy().into_owned());
            }
        }
        Err(Error::new_resolving(base, name))
    }
}

struct FsLoader;

impl Loader for FsLoader {
    fn load<'js>(&mut self, ctx: &Ctx<'js>, path: &str) -> rquickjs::Result<Module<'js>> {
        if path == "cloudflare:workers" {
            return Module::declare(ctx.clone(), path, CLOUDFLARE_WORKERS_MOD);
        }
        let src = fs::read_to_string(path).map_err(|_| Error::new_loading(path))?;
        Module::declare(ctx.clone(), path, src)
    }
}

fn host_read_opt(path: String) -> Option<String> {
    fs::read_to_string(&path).ok()
}

fn host_write(path: String, data: String) -> rquickjs::Result<bool> {
    if let Some(parent) = Path::new(&path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&path, data).map_err(|e| Error::new_from_js_message("host_write", "fs", e.to_string()))?;
    Ok(true)
}

fn host_remove(path: String) -> bool {
    fs::remove_file(&path).is_ok()
}

fn host_list(dir: String) -> String {
    let mut names = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for ent in entries.flatten() {
            if let Some(name) = ent.file_name().to_str() {
                names.push(name.to_string());
            }
        }
    }
    names.sort();
    serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string())
}

fn host_uuid() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = process::id() as u128;
    let mixed = nanos ^ (pid << 48) ^ 0x5f3759df_u128;
    format!(
        "{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}",
        (mixed & 0xffff_ffff) as u32,
        ((mixed >> 32) & 0xffff) as u16,
        ((mixed >> 48) & 0x0fff) as u16,
        ((mixed >> 60) & 0x0fff) as u16,
        ((mixed >> 72) & 0xffff_ffff_ffff) as u64,
    )
}

fn install_host_fns(ctx: &Ctx<'_>) -> rquickjs::Result<()> {
    let g = ctx.globals();
    g.set("__host_read_opt", Function::new(ctx.clone(), host_read_opt)?)?;
    g.set("__host_write", Function::new(ctx.clone(), host_write)?)?;
    g.set("__host_remove", Function::new(ctx.clone(), host_remove)?)?;
    g.set("__host_list", Function::new(ctx.clone(), host_list)?)?;
    g.set("__host_uuid", Function::new(ctx.clone(), host_uuid)?)?;
    ctx.eval::<(), _>(RUNTIME_SHIM)?;
    Ok(())
}

fn pump_jobs(ctx: &Ctx<'_>) -> Result<(), String> {
    while ctx.execute_pending_job() {}
    Ok(())
}

fn load_worker_module(ctx: &Ctx<'_>, entry_path: &str) -> Result<(), String> {
    let abs = fs::canonicalize(entry_path)
        .unwrap_or_else(|_| PathBuf::from(entry_path))
        .to_string_lossy()
        .into_owned();
    let source = fs::read_to_string(&abs).map_err(|e| format!("failed to read {abs}: {e}"))?;
    let module = Module::declare(ctx.clone(), abs.as_str(), source)
        .map_err(|e| format!("syntax error in {abs}: {e}"))?;
    let (evaluated, promise) = module.eval().map_err(|e| format!("eval error in {abs}: {e}"))?;
    pump_jobs(ctx)?;
    let _ = promise.finish::<Value>().map_err(|e| format!("module reject in {abs}: {e}"))?;
    let ns: Object = evaluated
        .namespace()
        .map_err(|e| format!("module namespace error: {e}"))?;
    ctx.globals()
        .set("__sporedWorkerModule", ns)
        .map_err(|e| format!("global bind error: {e}"))?;
    Ok(())
}

fn invoke_fetch(
    ctx: &Ctx<'_>,
    method: &str,
    url: &str,
    headers: &BTreeMap<String, String>,
    body: &str,
    kv_dir: &str,
    r2_dir: &str,
) -> Result<String, String> {
    let req_json = serde_json::json!({
        "url": url,
        "method": method,
        "headers": headers,
        "body": body,
    });
    let env_json = serde_json::json!({
        "kvDir": kv_dir,
        "r2Dir": r2_dir,
    });
    let script = format!(
        "globalThis.__sporedLogs = []; globalThis.__sporedResult = null; globalThis.__sporedError = null; globalThis.__sporedRun({req_json}, {env_json}).then(r => {{ globalThis.__sporedResult = r; }}).catch(e => {{ globalThis.__sporedError = String(e && e.stack ? e.stack : e); }});"
    );
    ctx.eval::<(), _>(script)
        .map_err(|e| format!("invoke error: {e}"))?;
    pump_jobs(ctx)?;
    let g = ctx.globals();
    if let Ok(err) = g.get::<_, String>("__sporedError") {
        if !err.is_empty() {
            return Err(err);
        }
    }
    g.get::<_, String>("__sporedResult")
        .map_err(|e| format!("missing worker response: {e}"))
}

fn usage() {
    eprintln!("spored 0.1.0 — Rust + QuickJS-NG Workers micro-runtime for Spore DO");
    eprintln!("Usage:");
    eprintln!("  spored version");
    eprintln!("  spored fetch <worker.js> [METHOD] [PATH] [--body STR] [--header K:V] [--kv-dir DIR] [--r2-dir DIR] [--json]");
    eprintln!("  spored bench <worker.js> <N> [PATH]");
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        usage();
        process::exit(1);
    }

    match args[1].as_str() {
        "version" | "--version" | "-v" => {
            let info = serde_json::json!({
                "name": "spored",
                "version": "0.1.0",
                "engine": "QuickJS-NG (rquickjs)",
                "arch": env::consts::ARCH,
                "jit": false,
                "bindings": ["KV", "R2", "AI", "MCP", "FS"],
            });
            println!("{}", info);
        }
        "fetch" => {
            if args.len() < 3 {
                usage();
                process::exit(1);
            }
            let entry = args[2].clone();
            let mut method = "GET".to_string();
            let mut path = "/".to_string();
            let mut body = String::new();
            let mut headers: BTreeMap<String, String> = BTreeMap::new();
            let mut kv_dir = "/workspace/.spored/kv".to_string();
            let mut r2_dir = "/mnt/r2".to_string();
            let mut json_mode = false;

            let mut pos_idx = 0;
            let mut i = 3;
            while i < args.len() {
                match args[i].as_str() {
                    "--body" if i + 1 < args.len() => {
                        body = args[i + 1].clone();
                        i += 2;
                    }
                    "--header" if i + 1 < args.len() => {
                        if let Some((k, v)) = args[i + 1].split_once(':') {
                            headers.insert(k.trim().to_string(), v.trim().to_string());
                        }
                        i += 2;
                    }
                    "--kv-dir" if i + 1 < args.len() => {
                        kv_dir = args[i + 1].clone();
                        i += 2;
                    }
                    "--r2-dir" if i + 1 < args.len() => {
                        r2_dir = args[i + 1].clone();
                        i += 2;
                    }
                    "--json" => {
                        json_mode = true;
                        i += 1;
                    }
                    other if !other.starts_with("--") => {
                        if pos_idx == 0 {
                            if other.starts_with('/') || other.starts_with("http") {
                                path = other.to_string();
                                pos_idx = 2;
                            } else {
                                method = other.to_uppercase();
                                pos_idx = 1;
                            }
                        } else if pos_idx == 1 {
                            path = other.to_string();
                            pos_idx = 2;
                        }
                        i += 1;
                    }
                    _ => i += 1,
                }
            }

            let url = if path.starts_with("http://") || path.starts_with("https://") {
                path
            } else {
                format!("https://spore.local{}", if path.starts_with('/') { path } else { format!("/{path}") })
            };

            let t0 = Instant::now();
            let rt = Runtime::new().expect("rquickjs runtime");
            rt.set_memory_limit(24 * 1024 * 1024);
            rt.set_loader(FsResolver, FsLoader);
            let ctx = Context::full(&rt).expect("rquickjs context");

            let result = ctx.with(|ctx| -> Result<String, String> {
                install_host_fns(&ctx).map_err(|e| format!("shim error: {e}"))?;
                load_worker_module(&ctx, &entry)?;
                invoke_fetch(&ctx, &method, &url, &headers, &body, &kv_dir, &r2_dir)
            });

            let elapsed_us = t0.elapsed().as_micros();
            match result {
                Ok(raw_json) => {
                    let mut parsed: serde_json::Value =
                        serde_json::from_str(&raw_json).unwrap_or_else(|_| serde_json::json!({ "body": raw_json }));
                    if let Some(obj) = parsed.as_object_mut() {
                        obj.insert("elapsedUs".to_string(), serde_json::json!(elapsed_us));
                        obj.insert("engine".to_string(), serde_json::json!("spored/QuickJS-NG"));
                    }
                    if json_mode {
                        println!("{}", serde_json::to_string(&parsed).unwrap());
                    } else {
                        println!("{}", parsed["body"].as_str().unwrap_or(""));
                    }
                }
                Err(err) => {
                    eprintln!("spored error: {err}");
                    process::exit(1);
                }
            }
        }
        "bench" => {
            if args.len() < 4 {
                usage();
                process::exit(1);
            }
            let entry = args[2].clone();
            let count: usize = args[3].parse().unwrap_or(100).max(1);
            let path = args.get(4).cloned().unwrap_or_else(|| "/".to_string());
            let url = format!("https://spore.local{}", if path.starts_with('/') { path } else { format!("/{path}") });

            let rt = Runtime::new().expect("rquickjs runtime");
            rt.set_memory_limit(24 * 1024 * 1024);
            rt.set_loader(FsResolver, FsLoader);
            let ctx = Context::full(&rt).expect("rquickjs context");
            let headers = BTreeMap::new();

            let out = ctx.with(|ctx| -> Result<(u128, u128), String> {
                let t_boot = Instant::now();
                install_host_fns(&ctx).map_err(|e| format!("shim error: {e}"))?;
                load_worker_module(&ctx, &entry)?;
                let boot_us = t_boot.elapsed().as_micros();

                let t_run = Instant::now();
                for _ in 0..count {
                    invoke_fetch(&ctx, "GET", &url, &headers, "", "/workspace/.spored/kv", "/mnt/r2")?;
                }
                Ok((boot_us, t_run.elapsed().as_micros()))
            });

            match out {
                Ok((boot_us, total_us)) => {
                    let avg_us = total_us / (count as u128);
                    println!(
                        "{}",
                        serde_json::json!({
                            "engine": "spored/QuickJS-NG",
                            "requests": count,
                            "bootUs": boot_us,
                            "totalUs": total_us,
                            "avgUsPerReq": avg_us,
                            "reqPerSec": if total_us > 0 { (count as u128) * 1_000_000 / total_us } else { 0 }
                        })
                    );
                }
                Err(err) => {
                    eprintln!("spored bench error: {err}");
                    process::exit(1);
                }
            }
        }
        _ => {
            usage();
            process::exit(1);
        }
    }
}
