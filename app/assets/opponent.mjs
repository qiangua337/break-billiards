import {planBotShot} from './planner.mjs'
onmessage=({data:{game,difficulty,number}})=>{
  try{postMessage({number,input:planBotShot(game,difficulty)})}
  catch{postMessage({number,input:null})}
}
