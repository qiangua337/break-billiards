import {buildSync} from 'esbuild'
buildSync({stdin:{contents:'export {toDataURL} from "qrcode"',resolveDir:process.cwd()},bundle:true,minify:true,format:'esm',outfile:'app/assets/qr.mjs'})
