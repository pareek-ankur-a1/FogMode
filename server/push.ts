import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import * as webpush from 'web-push'
import type { PushSubscription, VapidKeys } from 'web-push'
import { z } from 'zod'

// The browser supplies a URL. Only send to known browser push services.
const endpoint = z.string().max(2048).refine(value=>{
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  if (url.protocol!=='https:' || url.username || url.password || url.port || url.hash ||
      url.href!==value || url.pathname.length<2) return false
  return (url.hostname==='fcm.googleapis.com' && /^\/(fcm|wp)\//.test(url.pathname)) ||
    (url.hostname==='updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')) ||
    url.hostname==='web.push.apple.com' ||
    /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
})
export const subscription = z.strictObject({
  endpoint,keys:z.strictObject({
    auth:z.string().regex(/^[\w-]{22}$/),p256dh:z.string().regex(/^[\w-]{87}$/)
  })
})
export type Message = {title:string,body:string}
export type Push = {
  publicKey:()=>Promise<string>
  send:(target:PushSubscription,message:Message)=>Promise<'accepted'|'expired'|'failed'>
}

export function createPush(parameter?:string):Push {
  let cached:Promise<VapidKeys>|undefined
  async function load() {
    if (!parameter) return webpush.generateVAPIDKeys()
    const client = new SSMClient({maxAttempts:2})
    const result = await client.send(new GetParameterCommand({Name:parameter,WithDecryption:true}))
    return JSON.parse(result.Parameter!.Value!) as VapidKeys
  }
  const keys = ()=>cached ??= load().catch(error=>{cached=undefined; throw error})
  return {
    async publicKey(){ return (await keys()).publicKey },
    async send(target,message){
      try {
        const {headers,body} = webpush.generateRequestDetails(subscription.parse(target),JSON.stringify(message),{
          TTL:90,urgency:'high',vapidDetails:{...await keys(),subject:'https://github.com/pareek-ankur-a1/FogMode'}
        })
        const result = await fetch(target.endpoint,{
          method:'POST',redirect:'error',headers:headers as Record<string,string>,
          body:new Uint8Array(body!),signal:AbortSignal.timeout(4000)
        })
        await result.body?.cancel()
        if (result.status===404 || result.status===410) return 'expired'
        return result.ok ? 'accepted' : 'failed'
      } catch {
        // Provider errors can contain subscription URLs. Keep them out of logs.
        return 'failed'
      }
    }
  }
}
