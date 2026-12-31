using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Text;

// The only input is an ASCII URL with a fixed APK filename, a local IPv4
// literal, port and 128-bit random path. Version 5-M fits all of these.
internal sealed class LocalCode
{
    private const int Modules = 37;
    private readonly bool[,] matrix = new bool[Modules, Modules];
    private readonly bool[,] fixedCell = new bool[Modules, Modules];

    private void Set(int x, int y, bool value) {
        if (x < 0 || y < 0 || x >= Modules || y >= Modules) return;
        fixedCell[x,y] = true;
        matrix[x,y] = value;
    }
    private void Target(int x,int y,int size) {
        for (int row=-size;row<=size;row++)
            for (int col=-size;col<=size;col++) {
                int d = Math.Max(Math.Abs(row),Math.Abs(col));
                Set(x+col,y+row,size==4 ? (d==3 || d<2) : d!=1);
            }
    }
    private static int Times(int x,int y) {
        int r=0;
        while (y != 0) {
            if ((y&1)!=0) r^=x;
            x<<=1;
            if (x>255) x^=0x11d;
            y>>=1;
        }
        return r;
    }
    private static byte[] Payload(string url) {
        var bytes=Encoding.ASCII.GetBytes(url);
        if (bytes.Length>84) throw new ArgumentException("二维码内容过长");
        // Byte-mode header followed by eight length bits, then the payload.
        var plain=new int[86];
        plain[0]=64 | bytes.Length>>4;
        plain[1]=(bytes.Length&15)<<4;
        for(int i=0;i<bytes.Length;i++) {
            plain[i+1]|=bytes[i]>>4;
            plain[i+2]=(bytes[i]&15)<<4;
        }
        for(int i=bytes.Length+2;i<plain.Length;i++) plain[i]=(i-bytes.Length)%2==0 ? 236 : 17;
        // Build the standard degree-24 QR error correction polynomial.
        var generator=new int[25];
        generator[0]=1;
        int alpha=1;
        for (int i=1;i<=24;i++){
            for (int k=i;k>0;k--) generator[k]^=Times(generator[k-1],alpha);
            alpha=Times(alpha,2);
        }
        var words=new byte[134];
        for(int block=0;block<2;block++) {
            var tmp=new int[67];
            Array.Copy(plain, block*43, tmp, 0, 43);
            for(int j=0;j<43;j++) {
                words[2*j+block]=(byte)plain[block*43+j];
                int f=tmp[j];
                for(int k=1;k<=24;k++) tmp[j+k]^=Times(generator[k],f);
            }
            for(int j=43;j<67;j++) words[2*j+block]=(byte)tmp[j];
        }
        return words;
    }
    internal LocalCode(string url) {
        var data=Payload(url);
        for(int i=0;i<Modules;i++){
            Set(6,i,(i&1)==0);
            Set(i,6,(i&1)==0);
        }
        Target(3,3,4);Target(33,3,4);Target(3,33,4);Target(30,30,2);
        // Fixed medium correction, mask 0, format bits 101010000010010.
        for(int k=0;k<15;k++) {
            bool value=(0x5412 & (1<<k))!=0;
            Set(8,k<6?k:k<8?k+1:k+22,value);
            Set(k<8?36-k:k==8?7:14-k,8,value);
        }
        Set(8,29,true);
        bool up=true;
        int n=0;
        for(int right=36;right>0;right-=2){
            if(right==6)right--;
            for(int row=0;row<Modules;row++){
                int y=up?36-row:row;
                for(int x=right;x>=right-1;x--){
                    if(fixedCell[x,y])continue;
                    bool value=n<1072&&(data[n/8]&(128>>(n%8)))!=0;
                    matrix[x,y]=value^(((x+y)&1)==0);
                    n++;
                }
            }
            up=!up;
        }
        if(n!=1079)throw new InvalidOperationException("二维码尺寸有误");
    }
    internal Bitmap Render(int step) {
        var image=new Bitmap(45*step,45*step,PixelFormat.Format24bppRgb);
        using(var g=Graphics.FromImage(image))
        using(var ink=new SolidBrush(Color.FromArgb(6,17,31))){
            g.Clear(Color.White);
            for(int row=0;row<Modules;row++)for(int col=0;col<Modules;col++)
                if(matrix[col,row])g.FillRectangle(ink,(col+4)*step,(row+4)*step,step,step);
        }
        return image;
    }
}
