# NetLab guest images

Vite emits these assets with content hashes. The student downloads them when starting the virtual machine. The guest uses a RAM filesystem with the three NetLab scripts added as an initramfs overlay at boot.

| File | Upstream artifact | SHA-256 |
| --- | --- | --- |
| `buildroot-6.8.12.bin` | [v86 Buildroot Linux 6.8.12 image](https://i.copy.sh/buildroot-bzimage68.bin) | `507a759c70ab7a490a233be454d0b5b88bc667956a410b531cb4edc091e2eb1c` |
| `seabios.bin` | [v86 SeaBIOS binary](https://github.com/copy/v86/blob/9457e7a2f6890f3133bb6ac0f749e588f63c4c36/bios/seabios.bin) | `73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98` |

The prebuilt Buildroot image contains the Linux kernel and a userspace including BusyBox, iputils, curl and socat. Each component retains its upstream license. [v86 image documentation](https://github.com/copy/v86#how-to-build-run-and-embed), [Linux 6.8.12 source](https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-6.8.12.tar.xz), [BusyBox 1.36.1 source](https://busybox.net/downloads/busybox-1.36.1.tar.bz2).

SeaBIOS is built from release 1.16.2 under LGPLv3. [Upstream firmware and build configuration](https://github.com/copy/v86/blob/9457e7a2f6890f3133bb6ac0f749e588f63c4c36/bios/fetch-and-build-seabios.sh).
