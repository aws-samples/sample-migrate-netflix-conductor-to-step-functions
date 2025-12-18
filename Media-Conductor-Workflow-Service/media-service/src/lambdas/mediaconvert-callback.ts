import { EventBridgeEvent } from 'aws-lambda';
import axios from 'axios';

const CONDUCTOR_URL = process.env.CONDUCTOR_URL!;

export const handler = async (event: EventBridgeEvent<'MediaConvert Job State Change', any>) => {
  const detail = event.detail;
  const jobId = detail.jobId;
  const status = detail.status;
  const workflowId = detail.userMetadata?.workflowId;

  if (!workflowId) {
    console.log('No workflowId in job metadata, skipping');
    return;
  }

  console.log(`MediaConvert job ${jobId} ${status} for workflow ${workflowId}`);

  if (status === 'COMPLETE') {
    await axios.post(`${CONDUCTOR_URL}/api/tasks`, {
      workflowInstanceId: workflowId,
      taskRefName: 'mediaconvert',
      status: 'COMPLETED',
      outputData: {
        jobId,
        status: 'COMPLETE',
        outputFiles: detail.outputGroupDetails
      }
    });
  } else if (status === 'ERROR') {
    await axios.post(`${CONDUCTOR_URL}/api/tasks`, {
      workflowInstanceId: workflowId,
      taskRefName: 'mediaconvert',
      status: 'FAILED',
      reasonForIncompletion: detail.errorMessage || 'MediaConvert job failed'
    });
  }
};
