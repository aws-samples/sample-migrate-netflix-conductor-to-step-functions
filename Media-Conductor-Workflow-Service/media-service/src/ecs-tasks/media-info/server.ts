import express from 'express';
import { MediaInfoExtractor } from '../../utils/media-info';
import { validateMediaFile, sanitizeForLogging } from '../../utils/security';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoClient } from '../../utils/aws-clients';

const app = express();
const PORT = process.env.PORT || 3000;
const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE!;

app.use(express.json());

app.post('/media-info', async (req, res): Promise<void> => {
  try {
    const { workflowId, mediaFile } = req.body;

    if (!workflowId || !mediaFile) {
      res.status(400).json({
        status: 'FAILED',
        reasonForIncompletion: 'Missing required parameters: workflowId or mediaFile'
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

    const mediaInfo = await MediaInfoExtractor.extractMediaInfo(validatedMediaFile);
    
    // Update DynamoDB
    await dynamoClient.send(new UpdateCommand({
      TableName: WORKFLOW_TABLE,
      Key: { workflowId },
      UpdateExpression: 'SET mediaInfo = :mediaInfo, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':mediaInfo': mediaInfo,
        ':updatedAt': new Date().toISOString()
      }
    }));

    const assetType = mediaInfo.type === 'video' ? 'video' : 'audio';

    res.json({
      mediaInfo,
      assetType,
      mediaType: mediaInfo.type,
      isSupported: MediaInfoExtractor.isSupportedMediaFile(validatedMediaFile),
      recommendedPreset: mediaInfo.type !== 'unknown' 
        ? MediaInfoExtractor.getRecommendedPreset(mediaInfo)
        : null,
      status: 'COMPLETED'
    });

  } catch (error) {
    console.error('Media info extraction failed:', sanitizeForLogging(error));
    res.status(500).json({
      status: 'FAILED',
      reasonForIncompletion: `Media info extraction failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    });
  }
});

app.listen(PORT, () => {
  console.log(`Media Info service listening on port ${PORT}`);
});