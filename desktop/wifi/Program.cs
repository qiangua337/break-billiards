using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal sealed class DownloadWindow : Form
{
    readonly byte[] apk;
    readonly ComboBox adapters=new ComboBox();
    readonly TextBox url=new TextBox();
    readonly PictureBox picture=new PictureBox();
    readonly Label status=new Label();
    readonly Button copy=new Button();
    readonly Stopwatch elapsed=new Stopwatch();
    readonly Timer clock=new Timer();
    Transfer transfer;
    readonly Color mint=Color.FromArgb(95,246,198);
    readonly Color ink=Color.FromArgb(12,27,47);
    Label AddText(string text,int y,int height,float size,Color color,bool heavy=false){
        var label=new Label{Text=text,ForeColor=color,TextAlign=ContentAlignment.MiddleCenter,
            Font=new Font("Microsoft YaHei UI",size,heavy?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel)};
        label.SetBounds(5,y,434,height);Controls.Add(label);return label;
    }
    Button MakeButton(Button b,string text,int x,int y,int width,Color fill,Color color){
        b.Text=text;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.BackColor=fill;b.ForeColor=color;b.Cursor=Cursors.Hand;
        b.SetBounds(x,y,width,36);Controls.Add(b);return b;
    }
    public DownloadWindow(byte[] package){
        apk=package;
        Text="BREAK 台球 1.9  ·  安卓扫码下载";
        BackColor=ink;ForeColor=Color.White;StartPosition=FormStartPosition.CenterScreen;
        AutoScaleMode=AutoScaleMode.None;FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;
        Font=new Font("Microsoft YaHei UI",14,FontStyle.Regular,GraphicsUnit.Pixel);
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize=new Size(444,612);
        AddText("BREAK   /   台球 1.9",9,29,18,mint,true);
        AddText("安卓手机扫码下载",38,37,25,Color.White,true);
        AddText("手机和电脑连接同一 Wi-Fi，用系统相机扫码",78,26,15,Color.LightSteelBlue);
        picture.SetBounds(87,113,270,270);picture.BackColor=Color.White;
        picture.SizeMode=PictureBoxSizeMode.Zoom;Controls.Add(picture);
        status.SetBounds(0,387,444,28);status.TextAlign=ContentAlignment.MiddleCenter;
        status.ForeColor=mint;Controls.Add(status);
        adapters.DropDownStyle=ComboBoxStyle.DropDownList;adapters.SetBounds(23,420,298,30);
        adapters.DropDownWidth=390;Controls.Add(adapters);
        var reload=MakeButton(new Button(),"刷新网络",329,414,92,Color.FromArgb(40,63,97),Color.White);
        url.ReadOnly=true;url.Multiline=true;url.WordWrap=true;url.BorderStyle=BorderStyle.None;
        url.BackColor=ink;url.ForeColor=Color.LightSteelBlue;url.TextAlign=HorizontalAlignment.Center;
        url.Font=new Font("Consolas",14,FontStyle.Regular,GraphicsUnit.Pixel);
        url.SetBounds(21,459,402,43);Controls.Add(url);
        MakeButton(copy,"复制下载链接",23,507,193,mint,ink);
        var finish=MakeButton(new Button(),"停止分享并关闭",228,507,193,Color.FromArgb(40,63,97),Color.White);
        AddText("下载完再关闭。只分享安装包，30 分钟后自动停止。\n手机若无法打开，请选与手机同一网络的地址。",548,57,13,Color.LightSteelBlue);
        adapters.SelectedIndexChanged+=delegate{Restart();};
        reload.Click+=delegate{Fill();};
        finish.Click+=delegate{Close();};
        copy.Click+=delegate{
            if(transfer==null||transfer.Closed)return;
            try{Clipboard.SetText(transfer.Url);copy.Text="已复制下载链接";}
            catch(ExternalException){url.Focus();url.SelectAll();copy.Text="请按 Ctrl+C 复制";}
        };
        Shown+=delegate{elapsed.Start();Fill();clock.Start();};
        clock.Interval=500;
        clock.Tick+=delegate{RefreshTime();};
    }
    void Fill() {
        Stop();
        adapters.Items.Clear();
        try{foreach(var item in Adapter.Find())adapters.Items.Add(item);}
        catch(NetworkInformationException){}
        if(adapters.Items.Count>0)adapters.SelectedIndex=0;
        else status.Text="未检测到局域网地址，请连接 Wi-Fi 后刷新";
    }
    void RefreshTime(){
        if(transfer==null)return;
        int seconds=(int)Math.Ceiling(1800-elapsed.Elapsed.TotalSeconds);
        if(transfer.Closed||seconds<=0){Stop();status.Text="已停止分享。重新打开程序可生成新码。";return;}
        status.Text=String.Format("APK  ·  {0:0.0} MB     |     剩余 {1:00}:{2:00}",apk.Length/1048576.0,seconds/60,seconds%60);
    }
    void Stop(){
        if(transfer!=null)transfer.Dispose();
        transfer=null;copy.Enabled=false;url.Text="";
        var image=picture.Image;picture.Image=null;if(image!=null)image.Dispose();
    }
    void Restart(){
        Stop();
        var item=adapters.SelectedItem as Adapter;
        if(item==null)return;
        var left=1800000-elapsed.ElapsedMilliseconds;
        if(left<=0){status.Text="已停止分享。重新打开程序可生成新码。";return;}
        try {
            transfer=new Transfer(item,apk,(int)left);
            picture.Image=new LocalCode(transfer.Url).Render(6);
            url.Text=transfer.Url;copy.Text="复制下载链接";copy.Enabled=true;RefreshTime();
        }catch(Exception){
            Stop();status.Text="无法启用所选地址，请切换网络或刷新。";
        }
    }
    protected override void Dispose(bool disposing){
        if(disposing){clock.Stop();clock.Dispose();Stop();}
        base.Dispose(disposing);
    }
}

internal static class MainProgram
{
    private static string Request(Transfer s,string method,string target,string extra=""){
        using(var c=new TcpClient(AddressFamily.InterNetwork)){
            c.Connect(IPAddress.Loopback,s.Port);
            c.ReceiveTimeout=4000;
            using(var stream=c.GetStream()) {
                byte[] header=Encoding.ASCII.GetBytes(method+" "+target+" HTTP/1.1\r\nHost: 127.0.0.1:"+s.Port+"\r\n"+extra+"\r\n");
                stream.Write(header,0,header.Length);
                using(var reader=new StreamReader(stream,Encoding.ASCII))return reader.ReadToEnd();
            }
        }
    }
    static void Check(bool ok){if(!ok)throw new Exception("Local transfer verification failed");}
    static int SelfTest(){
        var local=new Adapter{Address=IPAddress.Loopback,Mask=IPAddress.Parse("255.0.0.0")};
        var fixture=Encoding.ASCII.GetBytes("sample-payload-only");
        using(var srv=new Transfer(local,fixture,5000)){
            string path=new Uri(srv.Url).AbsolutePath;
            Check(Request(srv,"GET","/healthz").EndsWith("\r\n\r\nok"));
            var body=Request(srv,"GET",path);
            Check(body.StartsWith("HTTP/1.1 200 ")&&body.EndsWith("\r\n\r\nsample-payload-only"));
            Check(body.Contains("application/vnd.android.package-archive"));
            Check(body.Contains("attachment; filename=\""+Transfer.Filename+"\""));
            Check(Request(srv,"HEAD",path).EndsWith("\r\n\r\n"));
            foreach(string range in new[]{"bytes=7-13","bytes=-12","bytes=0-"})
                Check(Request(srv,"GET",path,"Range: "+range+"\r\n").StartsWith("HTTP/1.1 206 "));
            Check(Request(srv,"GET",path,"Range: bytes=7-13\r\n").EndsWith("\r\n\r\npayload"));
            Check(Request(srv,"GET",path,"Range: bytes=30-\r\n").StartsWith("HTTP/1.1 416 "));
            Check(Request(srv,"POST",path).StartsWith("HTTP/1.1 405 "));
            foreach(string wrong in new[]{"/","/"+Transfer.Filename,"/index.html",path+"?new",path+"/../file",path+"%00"})
                Check(Request(srv,"GET",wrong).StartsWith("HTTP/1.1 404 "));
            string dir=AppDomain.CurrentDomain.BaseDirectory;
            using(var img=new LocalCode(srv.Url).Render(6))img.Save(Path.Combine(dir,"test-qr.png"),ImageFormat.Png);
            File.WriteAllText(Path.Combine(dir,"test-url.txt"),srv.Url,Encoding.ASCII);
        }
        using(var srv=new Transfer(local,fixture,120)){
            System.Threading.Thread.Sleep(350);
            Check(srv.Closed);
        }
        return 0;
    }
    [STAThread]
    public static int Main(string[] args){
        bool test=args.Length==1&&args[0]=="--self-test";
        try{
            if(test)return SelfTest();
            var file=new FileInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Transfer.Filename));
            if(!file.Exists||(file.Attributes&FileAttributes.ReparsePoint)!=0)
                throw new FileNotFoundException("请先完整解压文件夹，将此工具与 "+Transfer.Filename+" 放在同一文件夹。");
            if(file.Length<10000||file.Length>128*1024*1024)throw new IOException("安装包文件不完整。");
            var data=File.ReadAllBytes(file.FullName);
            if(data[0]!=80||data[1]!=75)throw new IOException("安装包格式错误。请重新下载。");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using(var form=new DownloadWindow(data))Application.Run(form);
            return 0;
        }catch(Exception err){
            if(test)Console.Error.WriteLine(err);
            else MessageBox.Show(err.Message,"BREAK 台球",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }
}
