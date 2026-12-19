import { PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import * as webpush from 'web-push'

// Never print or write the signing key to disk. Re-running must preserve existing subscriptions.
const client = new SSMClient({region:'ap-southeast-2'})
try {
  await client.send(new PutParameterCommand({
    Name:'/fog-mode/push',Type:'SecureString',Tier:'Standard',Overwrite:false,
    Value:JSON.stringify(webpush.generateVAPIDKeys())
  }))
  console.log('Created encrypted Web Push signing keys')
} catch (error) {
  if (error.name!=='ParameterAlreadyExists') throw new Error('Push setup failed: '+error.name)
  console.log('Keeping existing signing keys')
}
