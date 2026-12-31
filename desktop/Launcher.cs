using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("Break 台球 · 社区版")]
[assembly: AssemblyProduct("Break 台球 · 社区版")]
[assembly: AssemblyDescription("Break 台球 · 社区版 · 本地游戏与好友联机")]
[assembly: AssemblyVersion("1.9.0.0")]

// Keep the private Node process and its optional tunnel in a Windows job.
// The OS releases the entire owned process tree on close, even after a crash.
internal static class Native
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(SafeFileHandle job, int kind, ref JobLimits limits, int length);
    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
    [StructLayout(LayoutKind.Sequential)]
    private struct JobLimits
    {
        public long UserTime, JobTime;
        public uint LimitFlags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
        public ulong Reads, Writes, Other, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    internal static SafeFileHandle CreateJob()
    {
        SafeFileHandle job = CreateJobObject(IntPtr.Zero, null);
        var limits = new JobLimits { LimitFlags = 0x2000 }; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (job.IsInvalid || !SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)))
        {
            var error = new Win32Exception();
            job.Dispose();
            throw error;
        }
        return job;
    }
}

internal sealed class GameServer : IDisposable
{
    private SafeFileHandle job;
    private Process node;
    internal string Url { get; private set; }
    internal bool Alive { get { return node != null && !node.HasExited; } }

    // Resolve an absolute executable from PATH. Ignore relative search paths
    // so a game folder cannot silently override the player's Node install.
    private static string FindNode()
    {
        foreach (string raw in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            string folder = raw.Trim().Trim('"');
            if (!Regex.IsMatch(folder, @"^[a-zA-Z]:[\\/]")) continue;
            try
            {
                string file = Path.Combine(folder, "node.exe");
                if (File.Exists(file)) return file;
            }
            catch (ArgumentException) { }
        }
        throw new FileNotFoundException("未找到 Node.js，请先安装 Node.js 24 并重新打开游戏。");
    }

    internal GameServer(bool test)
    {
        string dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
        if (!File.Exists(Path.Combine(dir, "app", "server.mjs")) ||
            !File.Exists(Path.Combine(dir, "app", "index.html")))
            throw new FileNotFoundException("游戏文件不完整。请解压整个桌面版文件夹，并保留旁边的 data 目录。");
        job = Native.CreateJob();
        try
        {
            // Keep a stable origin for localStorage. Fall back only if the port is busy.
            if (!test && Start(dir, "18789", false)) return;
            if (Start(dir, "0", test)) return;
            throw new IOException("本地游戏服务启动失败，请检查 data 文件夹是否完整。");
        }
        catch { Dispose(); throw; }
    }

    private bool Start(string dir, string port, bool test)
    {
        var info = new ProcessStartInfo(FindNode(), "server.mjs") {
            WorkingDirectory = Path.Combine(dir, "app"), CreateNoWindow = true,
            UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables.Remove("PUBLIC_ORIGIN");
        info.EnvironmentVariables["PORT"] = port;
        info.EnvironmentVariables["HOST"] = test ? "127.0.0.1" : "0.0.0.0";
        node = new Process { StartInfo = info };
        node.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) {
            if (e.Data == null) return;
            Match local = Regex.Match(e.Data, @"http://127\.0\.0\.1:(\d{1,5})\b");
            if (local.Success) Url = local.Value;
        };
        node.ErrorDataReceived += delegate { }; // drain stderr without retaining user data
        node.Start();
        if (!Native.AssignProcessToJobObject(job, node.Handle))
        {
            var error = new Win32Exception();
            if (!node.HasExited) node.Kill();
            throw error;
        }
        node.BeginOutputReadLine();
        node.BeginErrorReadLine();
        // Only trust the URL emitted by our own new server, not another
        // application that happens to be serving a page on the same port.
        for (int i = 0; i < 240 && !node.WaitForExit(50); i++)
        {
            if (Url != null && Read("/healthz") == "ok") return true;
        }
        if (Alive) throw new TimeoutException("启动时间过长，请稍后重试。");
        node.WaitForExit();
        node.Dispose();
        node = null;
        Url = null;
        return false;
    }

    private string Read(string path)
    {
        var req = (HttpWebRequest)WebRequest.Create(Url + path);
        req.Proxy = null;
        req.AllowAutoRedirect = false;
        req.Timeout = req.ReadWriteTimeout = 1300;
        using (var response = req.GetResponse())
        using (var reader = new StreamReader(response.GetResponseStream())) return reader.ReadToEnd();
    }

    internal bool HasPlayers()
    {
        try
        {
            string status = Read("/api/lan");
            if (!status.Contains("\"activeRooms\"") || !status.Contains("\"localClients\"")) return true;
            return Regex.IsMatch(status, @"""(activeRooms|localClients)""\s*:\s*[1-9]");
        }
        catch (Exception) { return Alive; } // retain rooms if the service is temporarily busy
    }

    internal bool Ready()
    {
        return Read("/").IndexOf("<html", StringComparison.OrdinalIgnoreCase) >= 0 && !HasPlayers();
    }

    public void Dispose()
    {
        if (job != null) { job.Dispose(); job = null; }
        if (node != null)
        {
            try { if (!node.WaitForExit(2500)) node.Kill(); } catch (InvalidOperationException) { }
            node.Dispose();
            node = null;
        }
    }
}
