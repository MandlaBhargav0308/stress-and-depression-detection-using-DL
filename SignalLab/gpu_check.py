import sys


def check():
    if sys.version_info[:2] != (3, 12):
        raise SystemExit("Select the Python 3.12 environment used for your CUDA download.")
    try:
        import torch
    except ImportError:
        raise SystemExit("PyTorch is missing in " + sys.executable + ". Finish the CUDA install first.")
    print("Python:", sys.executable, "\nPyTorch:", torch.__version__, "| CUDA:", torch.version.cuda)
    if not torch.cuda.is_available():
        raise SystemExit("No working CUDA device. Run nvidia-smi and check the NVIDIA driver and Python environment. No CPU training started.")
    gpu = torch.cuda.get_device_properties(0)
    print(gpu.name, f"({gpu.total_memory/2**30:.1f} GiB)")
    a = torch.ones(8, 8, device="cuda")
    if (a @ a)[0, 0].item() != 8:
        raise RuntimeError("CUDA test failed")
    print("CUDA matrix test passed.")


if __name__ == "__main__":
    check()
