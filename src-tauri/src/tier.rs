use serde::Serialize;

#[derive(Debug, Serialize, Clone, PartialEq)]
pub enum ModelTier {
    Tiny,
    Small,
    Medium,
    Large,
}

#[derive(Debug, Serialize, Clone)]
pub struct TierConfig {
    pub tier: ModelTier,
    pub model_name: String,
    pub model_url: String,
    pub sha256_url: String,
    pub download_bytes: u64,
    pub context_size: u32,
    pub gpu_layers: u32,
    pub embedder_name: String,
    pub embedder_url: String,
    pub embedder_sha256_url: String,
    pub embedder_bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct ModelCatalogEntry {
    pub id: String,
    pub label: String,
    pub tier: ModelTier,
    pub model_name: String,
    pub model_url: String,
    pub sha256_url: String,
    pub download_bytes: u64,
    pub context_size: u32,
    pub gpu_layers: u32,
    pub min_ram_gb: f64,
    pub is_android: bool,
    pub embedder_name: String,
    pub embedder_url: String,
    pub embedder_sha256_url: String,
    pub embedder_bytes: u64,
}

impl ModelCatalogEntry {
    pub fn to_tier_config(&self) -> TierConfig {
        TierConfig {
            tier: self.tier.clone(),
            model_name: self.model_name.clone(),
            model_url: self.model_url.clone(),
            sha256_url: self.sha256_url.clone(),
            download_bytes: self.download_bytes,
            context_size: self.context_size,
            gpu_layers: self.gpu_layers,
            embedder_name: self.embedder_name.clone(),
            embedder_url: self.embedder_url.clone(),
            embedder_sha256_url: self.embedder_sha256_url.clone(),
            embedder_bytes: self.embedder_bytes,
        }
    }
}

pub const MODEL_DIR: &str = "models";
pub const EMBEDDER_DIR: &str = "embedders";

const EMBEDDER_NAME: &str = "bge-small-en-v1.5-q8_0.gguf";
const EMBEDDER_URL: &str =
    "https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf/resolve/main/bge-small-en-v1.5-q8_0.gguf";
const EMBEDDER_SHA_URL: &str =
    "https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf/raw/main/bge-small-en-v1.5-q8_0.gguf";
const EMBEDDER_BYTES: u64 = 36_806_944;

fn embedder() -> (&'static str, &'static str, &'static str, u64) {
    (EMBEDDER_NAME, EMBEDDER_URL, EMBEDDER_SHA_URL, EMBEDDER_BYTES)
}

fn entry(
    id: &str,
    label: &str,
    tier: ModelTier,
    model_name: &str,
    repo: &str,
    download_bytes: u64,
    context_size: u32,
    gpu_layers: u32,
    min_ram_gb: f64,
    is_android: bool,
) -> ModelCatalogEntry {
    let (embedder_name, embedder_url, embedder_sha256_url, embedder_bytes) = embedder();
    ModelCatalogEntry {
        id: id.into(),
        label: label.into(),
        tier,
        model_name: model_name.into(),
        model_url: format!("https://huggingface.co/{repo}/resolve/main/{model_name}"),
        sha256_url: format!("https://huggingface.co/{repo}/raw/main/{model_name}"),
        download_bytes,
        context_size,
        gpu_layers,
        min_ram_gb,
        is_android,
        embedder_name: embedder_name.into(),
        embedder_url: embedder_url.into(),
        embedder_sha256_url: embedder_sha256_url.into(),
        embedder_bytes,
    }
}

pub fn model_catalog(is_android: bool) -> Vec<ModelCatalogEntry> {
    if is_android {
        vec![
            entry("qwen25-05b", "Qwen2.5 0.5B — lightest (~0.5 GB)", ModelTier::Tiny, "qwen2.5-0.5b-instruct-q4_k_m.gguf", "Qwen/Qwen2.5-0.5B-Instruct-GGUF", 491_400_032, 2048, 0, 3.0, true),
            entry("qwen3-1.7b", "Qwen3 1.7B — balanced (~1.3 GB)", ModelTier::Medium, "Qwen3-1.7B-Q4_K_M.gguf", "ggml-org/Qwen3-1.7B-GGUF", 1_282_439_264, 4096, 0, 6.0, true),
        ]
    } else {
        vec![
            entry("qwen25-05b", "Qwen2.5 0.5B — lightest (~0.5 GB)", ModelTier::Tiny, "qwen2.5-0.5b-instruct-q4_k_m.gguf", "Qwen/Qwen2.5-0.5B-Instruct-GGUF", 491_400_032, 4096, 0, 3.0, false),
            entry("qwen3-1.7b", "Qwen3 1.7B — balanced (~1.3 GB)", ModelTier::Medium, "Qwen3-1.7B-Q4_K_M.gguf", "ggml-org/Qwen3-1.7B-GGUF", 1_282_439_264, 4096, 0, 6.0, false),
            entry("qwen3-4b", "Qwen3 4B — highest accuracy (~2.5 GB)", ModelTier::Large, "Qwen3-4B-Q4_K_M.gguf", "ggml-org/Qwen3-4B-GGUF", 2_497_280_640, 8192, 99, 12.0, false),
        ]
    }
}

pub fn catalog_by_id(is_android: bool, id: &str) -> Option<ModelCatalogEntry> {
    model_catalog(is_android).into_iter().find(|e| e.id == id)
}

pub fn detect_tier(total_ram_gb: f64, is_android: bool) -> String {
    if is_android {
        if total_ram_gb >= 6.0 {
            "qwen3-1.7b".into()
        } else {
            "qwen25-05b".into()
        }
    } else if total_ram_gb >= 12.0 {
        "qwen3-4b".into()
    } else if total_ram_gb >= 6.0 {
        "qwen3-1.7b".into()
    } else {
        "qwen25-05b".into()
    }
}

pub fn free_disk_ok(available_bytes: u64, needed_bytes: u64) -> bool {
    available_bytes > needed_bytes + 200_000_000
}
