using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Web.Script.Serialization;

internal static class AntigravityWatcher
{
    private const string MutexName = @"Local\AntigravityCatgirlPet.Watcher";
    private const string StopEventName = @"Local\AntigravityCatgirlPet.Watcher.Stop";
    private const int PollMs = 500;
    internal const string LaunchArgument = "--antigravity-auto-launch";
    internal const string QuitArgument = "--antigravity-auto-quit";
    private static readonly string[] AntigravityNames = { "Antigravity", "Antigravity IDE", "Antigravity-IDE" };

    private static int Main(string[] args)
    {
        if (args.Length != 1) return 1;
        if (args[0] == "--stop") return StopWatcher();

        string petPath = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", args[0]));
        bool firstInstance;
        using (var singleton = new Mutex(true, MutexName, out firstInstance))
        {
            if (!firstInstance) return 0;
            try
            {
                using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName))
                using (var current = Process.GetCurrentProcess())
                {
                    Watch(petPath, current.SessionId, stop);
                }
            }
            finally
            {
                singleton.ReleaseMutex();
            }
        }
        return 0;
    }

    private static int StopWatcher()
    {
        EventWaitHandle stop;
        if (!EventWaitHandle.TryOpenExisting(StopEventName, out stop)) return 0;
        using (stop) stop.Set();

        Mutex singleton;
        if (!Mutex.TryOpenExisting(MutexName, out singleton)) return 0;
        using (singleton)
        {
            try
            {
                if (!singleton.WaitOne(5000)) return 1;
            }
            catch (AbandonedMutexException)
            {
                // The watcher has already stopped; this thread now owns the mutex.
            }
            singleton.ReleaseMutex();
        }
        return 0;
    }

    private static void Watch(string petPath, int sessionId, EventWaitHandle stop)
    {
        string[] petNames = { Path.GetFileNameWithoutExtension(petPath) };
        var clock = Stopwatch.StartNew();
        var lifecycle = new Lifecycle();

        while (!stop.WaitOne(0) && File.Exists(petPath))
        {
            string argument = lifecycle.Update(IsRunning(AntigravityNames, sessionId), clock.ElapsedMilliseconds);
            bool mustBeRunning = argument == QuitArgument;
            if (argument != null && IsRunning(petNames, sessionId, petPath) == mustBeRunning && !stop.WaitOne(0))
            {
                if (!mustBeRunning || !RequestQuit(petPath, sessionId)) StartPet(petPath, argument);
            }
            if (stop.WaitOne(PollMs)) break;
        }
    }

    private sealed class BridgeInfo
    {
        public int pid { get; set; }
        public int port { get; set; }
        public string token { get; set; }
    }

    private static bool RequestQuit(string petPath, int sessionId)
    {
        string dataDir = Environment.GetEnvironmentVariable("AGPET_DATA_DIR");
        if (String.IsNullOrEmpty(dataDir))
        {
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AntigravityCatgirlPet");
        }

        try
        {
            var info = new JavaScriptSerializer().Deserialize<BridgeInfo>(File.ReadAllText(Path.Combine(dataDir, "bridge.json")));
            if (info == null || info.pid <= 0 || info.port < 1 || info.port > 65535 || String.IsNullOrEmpty(info.token)) return false;
            using (var pet = Process.GetProcessById(info.pid))
            {
                if (pet.SessionId != sessionId || !String.Equals(pet.MainModule.FileName, petPath, StringComparison.OrdinalIgnoreCase)) return false;
            }

            var request = WebRequest.CreateHttp("http://127.0.0.1:" + info.port + "/v1/follow/quit");
            request.Proxy = null;
            request.AllowAutoRedirect = false;
            request.Timeout = 1000;
            request.Method = "POST";
            request.ContentLength = 0;
            request.Headers["X-Agpet-Token"] = info.token;
            using (var response = (HttpWebResponse)request.GetResponse()) return response.StatusCode == HttpStatusCode.NoContent;
        }
        catch (IOException) { return false; }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (Win32Exception) { return false; }
    }

    internal sealed class Lifecycle
    {
        private const int QuitDelayMs = 5000;
        private bool wasRunning;
        private long? quitAt;

        internal string Update(bool? running, long now)
        {
            if (!running.HasValue) return null;

            bool changed = wasRunning != running.Value;
            wasRunning = running.Value;
            if (wasRunning)
            {
                quitAt = null;
                return changed ? LaunchArgument : null;
            }

            if (changed) quitAt = now + QuitDelayMs;
            if (!quitAt.HasValue || now < quitAt.Value) return null;

            quitAt = null;
            return QuitArgument;
        }
    }

    private static bool? IsRunning(string[] names, int sessionId, string expectedPath = null)
    {
        try
        {
            foreach (string name in names)
            {
                Process[] processes = Process.GetProcessesByName(name);
                try
                {
                    foreach (Process process in processes)
                    {
                        try
                        {
                            if (process.SessionId != sessionId || process.HasExited) continue;
                            if (expectedPath == null || String.Equals(process.MainModule.FileName, expectedPath, StringComparison.OrdinalIgnoreCase)) return true;
                        }
                        catch (InvalidOperationException) { }
                        catch (Win32Exception) { return null; }
                    }
                }
                finally
                {
                    foreach (Process process in processes) process.Dispose();
                }
            }
            return false;
        }
        catch (InvalidOperationException) { return null; }
        catch (Win32Exception) { return null; }
    }

    private static void StartPet(string petPath, string argument)
    {
        try
        {
            using (Process.Start(new ProcessStartInfo(petPath, argument)
            {
                WorkingDirectory = Path.GetDirectoryName(petPath),
                UseShellExecute = false
            })) { }
        }
        catch (Win32Exception) { }
    }
}
