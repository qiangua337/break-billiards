using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal sealed class TableWindow : Form
{
    private readonly GameServer game;
    private readonly EventWaitHandle reopen;
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    private readonly Microsoft.Web.WebView2.WinForms.WebView2 view;
    private readonly Label loading = new Label();
    private FormWindowState prior;
    private Rectangle normal;
    internal TableWindow(GameServer server, EventWaitHandle signal)
    {
        game=server;
        reopen=signal;
        Text = "BREAK 台球 · 社区版 1.8";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(12,19,28);
        MinimumSize = new Size(740,520);
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.PrimaryScreen.WorkingArea;
        ClientSize = new Size(Math.Min((int)(area.Width * .93),1600),Math.Min((int)(area.Height * .89),1050));
        if (area.Height < 900) WindowState = FormWindowState.Maximized;
        loading.ForeColor = Color.FromArgb(82,236,197);
        loading.Text = "BREAK    正在准备球桌…";
        loading.TextAlign = ContentAlignment.MiddleCenter;
        loading.Dock = DockStyle.Fill;
        loading.Font = new Font("Microsoft YaHei",15,FontStyle.Bold);
        view = new Microsoft.Web.WebView2.WinForms.WebView2 {
            Dock=DockStyle.Fill, DefaultBackgroundColor=BackColor
        };
        Controls.Add(view);Controls.Add(loading);loading.BringToFront();
        timer.Interval=800;
        timer.Tick+=delegate {
            if (!game.Alive) { timer.Stop(); MessageBox.Show("球房已停止，请重新启动。",Text); Close(); return; }
            if (reopen.WaitOne(0)) {
                if (WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
                Activate();
            }
        };
        timer.Start();
        Shown+=Initialize;
    }
    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                         "BreakBilliardsCommunity","WebView");
            var env = await Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(null,data,null);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.IsZoomControlEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.NavigationStarting+=delegate(object o,Microsoft.Web.WebView2.Core.CoreWebView2NavigationStartingEventArgs e) {
                if(e.Uri.StartsWith(game.Url+"/",StringComparison.Ordinal))return;
                e.Cancel=true;
                if (e.IsUserInitiated && e.Uri=="https://break-pool-club-17.guaqian6.chatgpt.site/")
                    Process.Start(new ProcessStartInfo(e.Uri){UseShellExecute=true});
            };
            core.DownloadStarting+=delegate(object o,Microsoft.Web.WebView2.Core.CoreWebView2DownloadStartingEventArgs e){
                if(!e.DownloadOperation.Uri.StartsWith("blob:"+game.Url+"/",StringComparison.Ordinal)){
                    e.Cancel=true;return;
                }
                var delay=e.GetDeferral();
                BeginInvoke((Action)delegate{
                    try{
                        using(var picker=new SaveFileDialog()){
                            picker.Title="导出对战记录";
                            picker.Filter="战绩备份 (*.json)|*.json";
                            picker.FileName="Break-对战记录-"+DateTime.Now.ToString("yyyy-MM-dd")+".json";
                            picker.DefaultExt="json";
                            if(picker.ShowDialog(this)==DialogResult.OK){e.ResultFilePath=picker.FileName;e.Handled=true;}
                            else e.Cancel=true;
                        }
                    }finally{delay.Complete();}
                });
            };
            core.NewWindowRequested+=delegate(object o,Microsoft.Web.WebView2.Core.CoreWebView2NewWindowRequestedEventArgs e){ e.Handled=true; };
            core.ContainsFullScreenElementChanged+=delegate {
                if (core.ContainsFullScreenElement) {
                    prior=WindowState;
                    normal=prior==FormWindowState.Normal?Bounds:RestoreBounds;
                    var screen=Screen.FromControl(this);
                    WindowState=FormWindowState.Normal;
                    FormBorderStyle=FormBorderStyle.None;
                    Bounds=screen.Bounds;
                } else {
                    FormBorderStyle=FormBorderStyle.Sizable;
                    Bounds=normal;
                    WindowState=prior;
                }
            };
            core.NavigationCompleted+=delegate { if(!IsDisposed){loading.Hide();view.Focus();} };
            core.Navigate(game.Url+"/");
        }
        catch(Exception ex)
        {
            if(IsDisposed)return;
            loading.Text="未能加载 WebView2。请在浏览器中打开\r\n\r\n"+game.Url+"\r\n\r\n游戏期间请保持此窗口开启。";
            loading.Click+=delegate{Clipboard.SetText(game.Url);};
            Console.Error.WriteLine(ex.Message);
        }
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing && game.Alive && game.HasPlayers() &&
            MessageBox.Show(this,"退出会关闭此电脑上的联机房间。确定退出游戏吗？","BREAK 台球",
                MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2) != DialogResult.Yes)
        { e.Cancel=true;return; }
        base.OnFormClosing(e);
    }
    protected override void Dispose(bool disposing)
    {
        if(disposing){timer.Stop();timer.Dispose();}
        base.Dispose(disposing);
    }
}

internal static class Launcher
{
    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    static readonly string lib=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"data","window");
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Play(GameServer server,EventWaitHandle signal){
        Microsoft.Web.WebView2.Core.CoreWebView2Environment.SetLoaderDllFolderPath(lib);
        using(var window=new TableWindow(server,signal))Application.Run(window);
    }
    [STAThread]
    public static int Main(string[] args)
    {
        bool test = args.Length == 1 && args[0] == "--self-test";
        try {
            if (test) { using(var server=new GameServer(true))return server.Ready()?0:2; }
            AppDomain.CurrentDomain.AssemblyResolve+=delegate(object o, ResolveEventArgs e) {
                string a = new AssemblyName(e.Name).Name;
                if (a=="Microsoft.Web.WebView2.Core" || a=="Microsoft.Web.WebView2.WinForms")
                    return Assembly.LoadFrom(Path.Combine(lib,a+".dll"));
                return null;
            };
            bool first;
            using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\BreakBilliardsCommunity.GameWindow.v18",out first))
            {
                if (!first){signal.Set();return 0;}
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using(var server=new GameServer(false))Play(server,signal);
            }
            return 0;
        } catch(Exception ex) {
            if(test)Console.Error.WriteLine(ex.Message);
            else MessageBox.Show(ex.Message,"BREAK 台球",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }
}
