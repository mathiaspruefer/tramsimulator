# Windows Unity 6 LTS Setup Guide — Gera Tram Simulator

This guide provides the exact steps to install **Unity 6 LTS** and complete **Phase M0-B** of Milestone M0 on Windows 10/11 (64-bit).

---

## 1. Pre-Installation Checks (Important Findings from Machine Inspection)

Before installing Unity or creating the Unity project, address these two findings from the 2026-12-18 environment check:

### A. Free Disk Space on `C:\`
- **Observed free space:** `18.4 GB` free out of `475.6 GB`.
- **Recommended free space before installing Unity 6 LTS:** At least **30–40 GB free**.
  - Unity Hub + Unity 6 LTS Editor + Windows Build Support (IL2CPP/Mono) + Documentation/Android-excluded install typically requires **~10–15 GB**.
  - A URP project's `Library/` cache, package cache, shader compilation cache, and Windows development builds require an additional **~3–8 GB**.

### B. Avoid Creating the Unity Project Inside OneDrive
- **Current workspace:** `C:\Users\mathi\OneDrive\Documents\Tram Simulator`
- Storing an active Unity project inside a OneDrive-synced folder commonly causes:
  - File-locking errors during asset import and C# domain reloads (`Library/`, `Temp/`).
  - Corrupted Unity asset caches and excessive OneDrive sync/CPU usage.
- **Recommendation:** Before creating the Unity project (`unity/GeraTramSimulator/`), move or clone this repository to a non-OneDrive local path such as:
  ```text
  C:\Dev\gera-tram-simulator
  ```
  (Alternatively, if you prefer to keep the folder where it is, pause/exclude the folder from OneDrive sync before opening it in Unity.)

---

## 2. Install Unity Hub and Unity 6 LTS

### Step 1 — Install Unity Hub
Download the official Windows installer from [unity.com/download](https://unity.com/download), **or** install via `winget` (after your approval):

```powershell
winget install --id Unity.UnityHub -e
```

Launch **Unity Hub**, sign in with a Unity account (Personal license is sufficient for development, subject to Unity's current eligibility terms), and confirm the default Editor install location.

### Step 2 — Install Latest Supported Unity 6 LTS
In **Unity Hub -> Installs -> Install Editor**:
1. Select the latest **Unity 6 LTS (`6000.x.xf1` LTS)** release (e.g., `6000.0.x LTS` or newer official Unity 6 LTS).
2. Select these modules:
   - **Windows Build Support (IL2CPP)** *(recommended alongside default Mono backend for Windows standalone builds)*
   - **Microsoft Visual Studio Community 2022** *(leave unchecked — VS 2022 Community is already installed; verify the "Game development with Unity" workload in Visual Studio Installer if C# IntelliSense/debugging is needed)*
3. Skip unneeded mobile/console/WebGL modules (Android, iOS, WebGL, Linux, macOS) to conserve disk space.

### Step 3 — Verify Installation from PowerShell
Once installed, verify the editor executable path (replace `<VERSION>` with the installed version):

```powershell
Get-ChildItem "C:\Program Files\Unity\Hub\Editor"
```

---

## 3. Creating the Unity 6 LTS URP Project (Phase M0-B)

Once Unity 6 LTS is installed (and once you confirm whether we should stay in the current folder or work in a non-OneDrive clone), either you or the agent can create the project:

### Option A — Via Unity Hub (Recommended)
1. Open **Unity Hub -> Projects -> New project**.
2. Select the installed **Unity 6 LTS** editor version.
3. Choose the template: **Universal 3D** *(URP — Core 3D URP template, NOT HDRP and NOT Built-in)*.
4. Set:
   - **Project name:** `GeraTramSimulator`
   - **Location:** `<repo-root>\unity` (so the project lives at `<repo-root>\unity\GeraTramSimulator`)
5. Uncheck "Connect to Unity Cloud" / "Use Unity Version Control" (we use Git).
6. Click **Create project** and wait for initial URP package import to complete.

### Option B — Via Unity CLI (Agent-Automated Once Unity Is Installed)
After Unity 6 LTS is installed, the agent can automate project creation, URP configuration, assembly definitions, the M0 orthographic test scene, EditMode test execution, and the Windows 64-bit development build via Unity batchmode.

---

## 4. Required M0-B Project Settings Checklist (Verified After Creation)

- [ ] **Render Pipeline:** URP asset assigned in `Project Settings -> Graphics` and `Quality`.
- [ ] **Input Handling:** `com.unity.inputsystem` installed; `Active Input Handling` set to **Input System Package (New)** (or **Both** during initial setup if needed by editor tools).
- [ ] **UI Text:** TextMeshPro essentials imported (`com.unity.ugui`).
- [ ] **Test Framework:** `com.unity.test-framework` enabled; EditMode & PlayMode test assemblies present.
- [ ] **Version Control / Serialization:** `Visible Meta Files` + `Force Text` asset serialization verified.
- [ ] **Target Platform:** Windows 64-bit (`StandaloneWindows64`).
- [ ] **M0 Minimal Test Scene:** `Assets/_Project/Scenes/M0_FoundationTest.unity` with orthographic camera (~45° tilt) and clearly labeled placeholder ground plane, added to Build Profiles / Build Settings.
- [ ] **Windows Development Build:** Clean build output in `unity/GeraTramSimulator/Builds/WindowsDev/` (gitignored) and launch verified.
