# SignalRGB for Harman Kardon SoundSticks 5

Unofficial Windows plugin and Bluetooth LE bridge. Sync the two satellites and subwoofer to a SignalRGB effect, even when your audio comes from another source.

**One physical lighting zone.** The plugin samples three canvas positions and mixes them into one color. It cannot set individual LEDs or control the satellites separately. The plugin and diagnostics currently use German labels.

## Install · v2.0.4

1. Download the source ZIP from Releases and extract it. You need SignalRGB, working Bluetooth LE and 64-bit Python with pip, venv and Tkinter available as `python`. Tested with Windows, Python 3.14 and SignalRGB 2.5.86.
2. Turn on the SoundSticks lights. In Harman Kardon One choose a static color or Fireplace, set a nonzero brightness and disconnect the app. Keep only one SoundSticks 5 system in range during setup. The bridge picks the first matching Bluetooth name.
3. Review Install.ps1. Open PowerShell in the extracted folder and run the following command as your normal user.

```powershell
.\Install.ps1
```

The installer creates a private Python environment in `%LOCALAPPDATA%\SoundSticksSignalRGB`, downloads Bleak and its dependencies from your configured pip index, copies the plugin to Documents\WhirlwindFX\Plugins and starts the bridge in a console. It does not configure automatic startup. If scripts are restricted, use the manual steps below.

4. Reload the plugin in SignalRGB and place the device on your canvas. Start with **Adaptive**, **Mix**, 45 ms and 60 Hz. Keep the bridge console open.

## Manual install and launch

Copy SoundSticks5.js into your SignalRGB plugin directory. For a fresh install, run the following in the extracted folder.

```powershell
$dir = "$env:LOCALAPPDATA\SoundSticksSignalRGB"
New-Item -ItemType Directory -Path $dir -ErrorAction Stop
Copy-Item SoundSticksBridge.py,SoundSticks-Diagnose.pyw $dir
python -m venv "$dir\.venv"
& "$dir\.venv\Scripts\python.exe" -m pip install -r requirements.txt
```

To start the bridge after manual installation or a reboot, run

```powershell
Set-Location "$env:LOCALAPPDATA\SoundSticksSignalRGB"
.\.venv\Scripts\python.exe SoundSticksBridge.py
```

## Tuning

| Setting | What it does |
| --- | --- |
| Wiedergabe | Adaptive compensates for sustained motion. Smooth filters more heavily. Performance skips Fireplace. Native Hybrid uses a wider orange range for Fireplace. |
| Farbquelle | Mix weights the center twice. Mitte, Links and Rechts select one sample. Dominant uses the brightest. |
| Glättung | Lower values reduce smoothing. Set to zero for a direct comparison. |
| Kaminfeuer bei Orange | Uses the native Fireplace preset for richer orange. Disable if switching profiles interrupts an effect. |
| Nachtmodus | Limits peak brightness. The minimum brightness is 1%, so black may still glow. |
| Bluetooth für HK One freigeben | Temporarily hands Bluetooth back to the phone app. Allow a few seconds. Disable to resume. |

The bridge listens on local UDP port 49651. Other local programs can send it colors. It uses Bluetooth for lighting only. SignalRGB can display the virtual device while the speaker is disconnected. From a second console in the installation directory run `.\.venv\Scripts\python.exe SoundSticks-Diagnose.pyw` to check the connection. **Verbunden** means connected. Check bridge.log if it keeps searching. Bluetooth acknowledgements measure command traffic, not visible LED frame rate. Color accuracy and response depend on the speaker firmware.

## Update or remove

Enable Bluetooth release, wait for **Freigegeben** and then stop the bridge with Ctrl+C. A graceful release attempts to restore the previous lighting. Back up the installed files. To update, replace the plugin and the two Python files, rerun the pip command from the new source folder and launch the bridge again. To uninstall, remove SoundSticks5.js from the plugin directory and delete only the SoundSticksSignalRGB installation directory. Reload plugins.

## Development

Run `node tests/render.cjs` from the repository root for simulated rendering tests. Run `.\Install.ps1 -TestOnly` to stage a separate environment under the printed temporary path and smoke-test diagnostics without connecting to a speaker. Delete that temporary folder when finished.

Independent community project. No affiliation with Harman Kardon or SignalRGB. Tested on one SoundSticks 5 system. Other models are unverified.
