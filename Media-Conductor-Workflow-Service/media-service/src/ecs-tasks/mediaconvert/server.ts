import express from 'express';
import { CreateJobCommand } from '@aws-sdk/client-mediaconvert';
import { CopyObjectCommand } from '@aws-sdk/client-s3';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { mediaConvertClient, dynamoClient, s3Client } from '../../utils/aws-clients';
import { createJobSettings } from '../../utils/mediaconvert-settings';
import { validateMediaFile, sanitizeForLogging } from '../../utils/security';

const app = express();
const PORT = process.env.PORT || 3000;
const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE!;
const MEDIACONVERT_ROLE = process.env.MEDIACONVERT_ROLE!;
const MEDIACONVERT_QUEUE = process.env.MEDIACONVERT_QUEUE;

app.use(express.json());

app.post('/mediaconvert', async (req, res): Promise<void> => {
  try {
    const { workflowId, mediaFile, mediaInfo, outputBucket, outputPrefix } = req.body;

    if (!workflowId || !mediaFile || !mediaInfo || !outputBucket) {
      res.status(400).json({
        status: 'FAILED',
        reasonForIncompletion: 'Missing required parameters'
      });
      return;
    }

    const validatedMediaFile = validateMediaFile(mediaFile);
    if (!validatedMediaFile) {
      res.status(400).json({
        status: 'FAILED',
        reasonForIncompletion: 'Invalid mediaFile structure'
      });
      return;
    }

    // Create MediaConvert job
    const jobSettings = createJobSettings(
      validatedMediaFile,
      mediaInfo,
      outputBucket,
      outputPrefix || 'processed/'
    );

    const jobResponse = await mediaConvertClient.send(new CreateJobCommand({
      Role: MEDIACONVERT_ROLE,
      Settings: jobSettings,
      Queue: MEDIACONVERT_QUEUE,
      UserMetadata: {
        workflowId,
        originalFile: `${validatedMediaFile.bucket}/${validatedMediaFile.key}`,
        mediaType: mediaInfo.type
      }
    }));

    const jobId = jobResponse.Job?.Id;
    if (!jobId) {
      throw new Error('MediaConvert job creation failed - no job ID returned');
    }

    // Move original file to output bucket
    const outputKey = `${outputPrefix || 'processed/'}original/${validatedMediaFile.key.split('/').pop()}`;
    await s3Client.send(new CopyObjectCommand({
      CopySource: `${validatedMediaFile.bucket}/${validatedMediaFile.key}`,
      Bucket: outputBucket,
      Key: outputKey
    }));

    // Update DynamoDB
    await dynamoClient.send(new UpdateCommand({
      TableName: WORKFLOW_TABLE,
      Key: { workflowId },
      UpdateExpression: 'SET jobId = :jobId, originalLocation = :originalLocation, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':jobId': jobId,
        ':originalLocation': `s3://${outputBucket}/${outputKey}`,
        ':updatedAt': new Date().toISOString()
      }
    }));

    res.json({
      jobId,
      jobArn: jobResponse.Job?.Arn,
      jobStatus: jobResponse.Job?.Status,
      outputLocation: `s3://${outputBucket}/${outputPrefix}`,
      originalLocation: `s3://${outputBucket}/${outputKey}`,
      proxyGenerated: true,
      assetType: mediaInfo.type || 'unknown',
      status: 'COMPLETED'
    });

  } catch (error) {
    console.error('MediaConvert job creation failed:', sanitizeForLogging(error));
    res.status(500).json({
      status: 'FAILED',
      reasonForIncompletion: `MediaConvert job creation failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    });
  }
});

app.listen(PORT, () => {
  console.log(`MediaConvert service listening on port ${PORT}`);
});