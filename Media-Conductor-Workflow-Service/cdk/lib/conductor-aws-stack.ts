/**
 * AWS-hosted Conductor Stack for Blog Demo
 * Deploys Conductor server to ECS with public access
 */

import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ConductorAwsStackProps extends cdk.StackProps {
  environment: string;
}

export class ConductorAwsStack extends cdk.Stack {
  public readonly conductorUrl: string;
  public readonly conductorUIUrl: string;

  constructor(scope: Construct, id: string, props: ConductorAwsStackProps) {
    super(scope, id, props);

    const { environment } = props;

    // Use default VPC for simplicity
    const vpc = ec2.Vpc.fromLookup(this, 'DefaultVpc', { isDefault: true });

    // ECS Cluster
    const cluster = new ecs.Cluster(this, 'ConductorCluster', {
      clusterName: `conductor-${environment}`,
      vpc
    });

    // Task Definition
    const taskDefinition = new ecs.FargateTaskDefinition(this, 'ConductorTaskDef', {
      memoryLimitMiB: 2048,
      cpu: 1024
    });

    // Conductor Container
    taskDefinition.addContainer('conductor', {
      image: ecs.ContainerImage.fromRegistry('conductoross/conductor-standalone:3.15.0'),
      memoryLimitMiB: 2048,
      environment: {
        'conductor.db.type': 'memory'
      },
      portMappings: [
        { containerPort: 8080, protocol: ecs.Protocol.TCP }, // API
        { containerPort: 5000, protocol: ecs.Protocol.TCP }  // UI
      ],
      healthCheck: {
        command: ['CMD-SHELL', 'curl -f http://localhost:8080/api/health || exit 1'],
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        retries: 3,
        startPeriod: cdk.Duration.seconds(60)
      },
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'conductor',
        logGroup: new logs.LogGroup(this, 'ConductorLogs', {
          logGroupName: `/ecs/conductor-${environment}`,
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY
        })
      })
    });

    // ECS Service
    const service = new ecs.FargateService(this, 'ConductorService', {
      cluster,
      taskDefinition,
      desiredCount: 1,
      assignPublicIp: true,
      serviceName: `conductor-${environment}`
    });

    // Application Load Balancer
    const alb = new elbv2.ApplicationLoadBalancer(this, 'ConductorALB', {
      vpc,
      internetFacing: true,
      loadBalancerName: `conductor-${environment}`
    });

    // Target Groups
    const apiTargetGroup = new elbv2.ApplicationTargetGroup(this, 'ApiTargetGroup', {
      vpc,
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      healthCheck: {
        path: '/api/health',
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(30)
      }
    });

    const uiTargetGroup = new elbv2.ApplicationTargetGroup(this, 'UITargetGroup', {
      vpc,
      port: 5000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      healthCheck: {
        path: '/',
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(30)
      }
    });

    // Listeners
    const apiListener = alb.addListener('ApiListener', {
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      defaultTargetGroups: [apiTargetGroup]
    });

    const uiListener = alb.addListener('UIListener', {
      port: 5000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      defaultTargetGroups: [uiTargetGroup]
    });

    // Register service with target groups
    service.registerLoadBalancerTargets({
      containerName: 'conductor',
      containerPort: 8080,
      newTargetGroupId: 'ApiTG',
      listener: ecs.ListenerConfig.applicationListener(apiListener, {
        protocol: elbv2.ApplicationProtocol.HTTP
      })
    });

    service.registerLoadBalancerTargets({
      containerName: 'conductor',
      containerPort: 5000,
      newTargetGroupId: 'UITG',
      listener: ecs.ListenerConfig.applicationListener(uiListener, {
        protocol: elbv2.ApplicationProtocol.HTTP
      })
    });

    // Store URLs
    this.conductorUrl = `http://${alb.loadBalancerDnsName}:8080`;
    this.conductorUIUrl = `http://${alb.loadBalancerDnsName}:5000`;

    // Outputs
    new cdk.CfnOutput(this, 'ConductorApiUrl', {
      value: this.conductorUrl,
      description: 'Conductor API URL'
    });

    new cdk.CfnOutput(this, 'ConductorUIUrl', {
      value: this.conductorUIUrl,
      description: 'Conductor UI URL'
    });
  }
}