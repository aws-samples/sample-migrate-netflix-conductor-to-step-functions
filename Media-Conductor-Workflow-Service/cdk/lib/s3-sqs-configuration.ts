/**
 * S3 to SQS Configuration
 * Replaces manual AWS CLI commands with CDK infrastructure code
 */

import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import * as iam from 'aws-cdk-lib/aws-iam';

export function configureS3ToSqsNotifications(
  bucket: s3.IBucket,
  queue: sqs.Queue,
  stackAccount: string
): void {
  
  // Add SQS policy for S3 notifications (replaces manual sqs set-queue-attributes)
  queue.addToResourcePolicy(new iam.PolicyStatement({
    effect: iam.Effect.ALLOW,
    principals: [new iam.ServicePrincipal('s3.amazonaws.com')],
    actions: ['sqs:SendMessage'],
    resources: [queue.queueArn],
    conditions: {
      StringEquals: {
        'aws:SourceAccount': stackAccount
      },
      ArnEquals: {
        'aws:SourceArn': bucket.bucketArn
      }
    }
  }));

  // Add S3 notification configuration (replaces manual s3api put-bucket-notification-configuration)
  // Note: This only works if the bucket is created in the same stack
  // For existing buckets, use s3.Bucket.fromBucketName() and manual configuration
  if (bucket instanceof s3.Bucket) {
    bucket.addObjectCreatedNotification(
      new s3n.SqsDestination(queue),
      { prefix: 'input/' }
    );
  }
}