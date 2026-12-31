using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal sealed class Adapter
{
    internal string Name;
    internal IPAddress Address, Mask;
    internal int Priority;
    public override string ToString(){return Name+"   ·   "+Address;}
    internal static bool IsLan(IPAddress ip) {
        if(ip.AddressFamily!=AddressFamily.InterNetwork)return false;
        var b=ip.GetAddressBytes();
        return b[0]==10 || (b[0]==172&&b[1]>=16&&b[1]<=31) || (b[0]==192&&b[1]==168);
    }
    internal bool Local(IPAddress remote) {
        if(IPAddress.IsLoopback(Address))return remote.Equals(Address);
        if(!IsLan(remote))return false;
        var x=Address.GetAddressBytes();var y=remote.GetAddressBytes();var m=Mask.GetAddressBytes();
        for(int i=0;i<4;i++)if((x[i]&m[i])!=(y[i]&m[i]))return false;
        return true;
    }
    internal static List<Adapter> Find() {
        var items=new List<Adapter>();
        foreach(var net in NetworkInterface.GetAllNetworkInterfaces()){
            if(net.OperationalStatus!=OperationalStatus.Up || net.NetworkInterfaceType==NetworkInterfaceType.Loopback)continue;
            try{
                var info=net.GetIPProperties();
                bool wifi=net.NetworkInterfaceType==NetworkInterfaceType.Wireless80211;
                bool routed=false;
                foreach(var g in info.GatewayAddresses)
                    if(g.Address.AddressFamily==AddressFamily.InterNetwork&&!g.Address.Equals(IPAddress.Any))routed=true;
                var description=(net.Name+" "+net.Description).ToLowerInvariant();
                bool virtualNic=false;
                foreach(string marker in new[]{"vmware","vethernet","vpn","virtual","tunnel","tap-","wireguard","wsl","hyper-v","zerotier"})
                    if(description.Contains(marker))virtualNic=true;
                foreach(var entry in info.UnicastAddresses) {
                    if(!IsLan(entry.Address)||entry.IPv4Mask==null||entry.IPv4Mask.Equals(IPAddress.Any))continue;
                    items.Add(new Adapter{Name=net.Name,Address=entry.Address,Mask=entry.IPv4Mask,
                        Priority=(wifi?60:0)+(routed?30:0)-(virtualNic?100:0)});
                }
            }catch(NetworkInformationException){}
        }
        items.Sort((x,y)=>y.Priority.CompareTo(x.Priority));
        return items;
    }
}

internal sealed class Transfer : IDisposable
{
    internal const string Filename="BREAK-1.8-Android.apk";
    private const string Mime="application/vnd.android.package-archive";
    private readonly Adapter adapter;
    private readonly byte[] payload;
    private readonly TcpListener listener;
    private readonly string host, path;
    private readonly object gate=new object();
    private readonly HashSet<TcpClient> clients=new HashSet<TcpClient>();
    private readonly Timer expiry;
    private volatile bool closed;
    internal bool Closed{get{return closed;}}
    internal int Port{get;private set;}
    internal string Url{get{return "http://"+host+path;}}
    internal Transfer(Adapter address,byte[] apk,int milliseconds) {
        if(!Adapter.IsLan(address.Address)&&!IPAddress.IsLoopback(address.Address))
            throw new InvalidOperationException("只支持局域网地址");
        adapter=address;
        payload=apk;
        var nonce=new byte[16];
        using(var rng=RandomNumberGenerator.Create())rng.GetBytes(nonce);
        path="/"+Convert.ToBase64String(nonce).TrimEnd('=').Replace('+','-').Replace('/','_')+"/"+Filename;
        listener=new TcpListener(address.Address,0);
        listener.ExclusiveAddressUse=true;
        listener.Start(8);
        Port=((IPEndPoint)listener.LocalEndpoint).Port;
        host=address.Address+":"+Port;
        expiry=new Timer(_=>Dispose(),null,milliseconds,Timeout.Infinite);
        var thread=new Thread(Accept);
        thread.IsBackground=true;
        thread.Start();
    }
    private void Accept(){
        try{
            while(!closed){
                var c=listener.AcceptTcpClient();
                lock(gate){
                    if(closed||clients.Count>=8||!adapter.Local(((IPEndPoint)c.Client.RemoteEndPoint).Address)){
                        c.Close();continue;
                    }
                    clients.Add(c);
                }
                ThreadPool.QueueUserWorkItem(Handle,c);
            }
        }catch(SocketException){}
         catch(ObjectDisposedException){}
         catch(InvalidOperationException){}
        finally{Dispose();}
    }
    private static void Write(NetworkStream stream,string message) {
        var b=Encoding.ASCII.GetBytes(message);
        stream.Write(b,0,b.Length);
    }
    private static void Reject(NetworkStream stream,string error,string extra=""){
        Write(stream,"HTTP/1.1 "+error+"\r\nConnection: close\r\nContent-Length: 0\r\n"+extra+"\r\n");
    }
    private void Handle(object item) {
        var c=(TcpClient)item;
        try{
            c.ReceiveTimeout=4500;
            c.SendTimeout=12000;
            using(var stream=c.GetStream()){
                var bytes=new byte[8192];
                int length=0;
                string request="";
                var readStart=DateTime.UtcNow;
                while(length<bytes.Length && (DateTime.UtcNow-readStart).TotalSeconds<5) {
                    int n=stream.Read(bytes,length,bytes.Length-length);
                    if(n<=0)return;
                    length+=n;
                    request=Encoding.ASCII.GetString(bytes,0,length);
                    if(request.Contains("\r\n\r\n"))break;
                }
                int end=request.IndexOf("\r\n\r\n",StringComparison.Ordinal);
                if(end<0){Reject(stream,"431 Request Header Fields Too Large");return;}
                var lines=request.Substring(0,end).Split(new[]{"\r\n"},StringSplitOptions.None);
                var parts=lines[0].Split(' ');
                if(parts.Length!=3||(parts[2]!="HTTP/1.0"&&parts[2]!="HTTP/1.1")){Reject(stream,"400 Bad Request");return;}
                if(parts[0]!="GET"&&parts[0]!="HEAD"){Reject(stream,"405 Method Not Allowed","Allow: GET, HEAD\r\n");return;}
                string authority=null,range=null;
                for(int i=1;i<lines.Length;i++){
                    int k=lines[i].IndexOf(':');
                    if(k<1){Reject(stream,"400 Bad Request");return;}
                    var key=lines[i].Substring(0,k).Trim().ToLowerInvariant();
                    var value=lines[i].Substring(k+1).Trim();
                    if(key=="host"){
                        if(authority!=null){Reject(stream,"400 Bad Request");return;}
                        authority=value;
                    }
                    if(key=="range")range=value;
                }
                if(authority!=host){Reject(stream,"400 Bad Request");return;}
                const string common="Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n";
                bool head=parts[0]=="HEAD";
                if(parts[1]=="/healthz"){
                    Write(stream,"HTTP/1.1 200 OK\r\n"+common+"Content-Type: text/plain\r\nContent-Length: 2\r\n\r\n"+(head?"":"ok"));
                    return;
                }
                if(parts[1]!=path){Reject(stream,"404 Not Found");return;}
                int from=0,to=payload.Length-1;
                var status="200 OK";
                var extra="";
                if(range!=null){
                    int dash=range.IndexOf('-');
                    if(!range.StartsWith("bytes=",StringComparison.OrdinalIgnoreCase)||dash<6||range.Contains(",")||
                       (dash==6&&dash+1==range.Length)||
                       (dash!=6&&!int.TryParse(range.Substring(6,dash-6),out from))||
                       (dash+1<range.Length&&!int.TryParse(range.Substring(dash+1),out to))||
                       from<0||from>=payload.Length||from>to||(dash==6&&to<=0)){
                        Reject(stream,"416 Range Not Satisfiable","Content-Range: bytes */"+payload.Length+"\r\n");return;
                    }
                    if(dash==6){from=Math.Max(0,payload.Length-to);to=payload.Length-1;}
                    to=Math.Min(to,payload.Length-1);
                    status="206 Partial Content";
                    extra="Content-Range: bytes "+from+"-"+to+"/"+payload.Length+"\r\n";
                }
                Write(stream,"HTTP/1.1 "+status+"\r\n"+common+"Accept-Ranges: bytes\r\n"+extra+
                    "Content-Type: "+Mime+"\r\nContent-Disposition: attachment; filename=\""+Filename+"\"\r\n"+
                    "Content-Length: "+(1+to-from)+"\r\n\r\n");
                if(!head)stream.Write(payload,from,to-from+1);
            }
        }catch(IOException){}
         catch(ObjectDisposedException){}
         catch(SocketException){}
         catch(InvalidOperationException){}
        finally{
            lock(gate)clients.Remove(c);
            c.Close();
        }
    }
    public void Dispose(){
        lock(gate){
            if(closed)return;
            closed=true;
            listener.Stop();expiry.Dispose();
            foreach(var c in clients)c.Close();
            clients.Clear();
        }
    }
}
