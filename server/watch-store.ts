import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb'
import type { Store, Watch } from './watch.ts'

export function watchStore(TableName:string,db=DynamoDBDocumentClient.from(new DynamoDBClient({maxAttempts:2}))):Store {
  return {
    async get(slot) {
      const result = await db.send(new GetCommand({TableName,Key:{slot},ConsistentRead:true}))
      return result.Item as Watch|undefined
    },
    async list() {
      // Only the fixed set of demo slots can be written to this table.
      const result = await db.send(new ScanCommand({TableName,ConsistentRead:true}))
      return (result.Items ?? []) as Watch[]
    },
    async save(row,previous) {
      try {
        // Prevent a late worker from reviving a stopped or replaced journey.
        await db.send(new PutCommand({TableName,Item:JSON.parse(JSON.stringify(row)),
          ...previous ? {
            ConditionExpression:'#token = :token AND checked = :checked AND '+
              '(attribute_not_exists(#rev) OR #rev = :rev)',
            ExpressionAttributeNames:{'#token':'token','#rev':'revision'},
            ExpressionAttributeValues:{':token':previous.token,':checked':previous.checked,':rev':previous.revision??0}
          } : {
            ConditionExpression:'attribute_not_exists(slot) OR expiresAt <= :now',
            ExpressionAttributeValues:{':now':Math.floor(Date.now()/1000)}
          }
        }))
        return true
      } catch(error) {
        if (error instanceof Error && error.name==='ConditionalCheckFailedException') return false
        throw error
      }
    },
    async remove(slot,token) {
      try {
        await db.send(new DeleteCommand({TableName,Key:{slot},ConditionExpression:'#token = :token',
          ExpressionAttributeNames:{'#token':'token'},ExpressionAttributeValues:{':token':token}}))
      } catch(error) {
        if (!(error instanceof Error && error.name==='ConditionalCheckFailedException')) throw error
      }
    }
  }
}
