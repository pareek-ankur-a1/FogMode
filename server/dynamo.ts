import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, DeleteCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { consensus, observationLifetime, type Progress } from '../src/community.ts'
import { parseCommand, reportQuery } from './community.ts'

export function dynamoReports(table:string, client = DynamoDBDocumentClient.from(
  new DynamoDBClient({ maxAttempts:2 })
)) {
  async function submit(body:unknown, now:number) {
    const row = parseCommand(body,now)
    if (!row) return 400
    if (!('trainId' in row)) {
      await client.send(new DeleteCommand({TableName:table, Key:{session:row.session}}))
      return 204
    }
    try {
      // A delayed request must never overwrite a newer station observation.
      await client.send(new PutCommand({
        TableName:table,
        Item:{...row, expiresAt:Math.floor((row.at+observationLifetime)/1000)+1},
        ConditionExpression:'attribute_not_exists(#id) OR #at < :cutoff OR ' +
          '(trainId = :train AND #at < :at AND #anchor < :anchor)',
        ExpressionAttributeNames:{'#id':'session','#at':'at','#anchor':'anchor'},
        ExpressionAttributeValues:{
          ':cutoff':now-observationLifetime, ':train':row.trainId, ':at':row.at, ':anchor':row.anchor
        }
      }))
      return 204
    } catch (error) {
      if (error instanceof Error && error.name==='ConditionalCheckFailedException') return 409
      throw error
    }
  }

  async function read(params:URLSearchParams, now:number) {
    const {trainId,scheduled} = reportQuery.parse(Object.fromEntries(params))
    // TTL cleanup is asynchronous. Only query the valid observation window.
    const result = await client.send(new QueryCommand({
      TableName:table, IndexName:'ByTrain',
      KeyConditionExpression:'trainId = :train AND #at BETWEEN :start AND :now',
      FilterExpression:'#anchor < :scheduled',
      ExpressionAttributeNames:{'#at':'at','#anchor':'anchor'},
      ExpressionAttributeValues:{
        ':train':trainId, ':start':now-observationLifetime, ':now':now, ':scheduled':scheduled
      },
      Limit:501
    }))
    // Don't infer a majority from a truncated sample on an overloaded train.
    if (result.LastEvaluatedKey || (result.ScannedCount ?? 0)>500) return null
    return consensus((result.Items ?? []) as Progress[]) ?? null
  }
  return {read,submit}
}
