import "dotenv/config";
import crypto from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const bucket = process.env.NEON_STORAGE_BUCKET || "assets";
let client;
function getClient() {
  const { AWS_ENDPOINT_URL_S3:endpoint, AWS_REGION:region, AWS_ACCESS_KEY_ID:accessKeyId, AWS_SECRET_ACCESS_KEY:secretAccessKey } = process.env;
  if (!endpoint || !region || !accessKeyId || !secretAccessKey) throw new Error("Neon Object Storage credentials are incomplete.");
  if (!client) client = new S3Client({ region, endpoint, forcePathStyle:true, credentials:{accessKeyId,secretAccessKey} });
  return client;
}
export async function putPrivateObject({key,body,contentType}) {
  await getClient().send(new PutObjectCommand({Bucket:bucket,Key:key,Body:body,ContentType:contentType}));
  return key;
}
export async function deletePrivateObject(key) {
  await getClient().send(new DeleteObjectCommand({Bucket:bucket,Key:key}));
}
export async function signedPrivateObjectUrl(key,expiresIn=300) {
  return getSignedUrl(getClient(),new GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn});
}
export async function testObjectStorage() {
  const key="health-check/"+crypto.randomUUID()+".txt", body=Buffer.from("ghost-club-neon-storage-ok","utf8");
  await putPrivateObject({key,body,contentType:"text/plain"});
  try {
    const response=await getClient().send(new GetObjectCommand({Bucket:bucket,Key:key}));
    const chunks=[]; for await (const chunk of response.Body) chunks.push(chunk);
    if (!Buffer.concat(chunks).equals(body)) throw new Error("Object Storage read-back mismatch.");
  } finally {
    await deletePrivateObject(key);
  }
  return {ok:true,bucket,roundTrip:true,cleanup:true};
}
