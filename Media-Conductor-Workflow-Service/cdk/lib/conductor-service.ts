import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ConductorServiceProps {
  vpc: ec2.Vpc;
  cluster: ecs.Cluster;
  environment: string;
}

export class ConductorService extends Construct {
  public readonly loadBalancer: elbv2.ApplicationLoadBalancer;
  public readonly service: ecs.FargateService;

  constructor(scope: Construct, id: string, props: ConductorServiceProps) {
    super(scope, id);

    const { vpc, cluster, environment } = props;

    // Task Definition - Increased memory for Conductor
    const taskDefinition = new ecs.FargateTaskDefinition(this, 'ConductorTaskDef', {
      memoryLimitMiB: 4096,
      cpu: 2048,
    });

    // Conductor Container - Using standalone image
    taskDefinition.addContainer('conductor', {
      image: ecs.ContainerImage.fromRegistry('conductoross/conductor-standalone:3.15.0'),
      memoryLimitMiB: 3584,
      environment: {
        'STAGE': environment,
        'CONFIG_PROP': 'config.properties',
        'conductor.db.type': 'memory',
        'conductor.app.asyncSystemTaskExecutors.http.readTimeout': '60000',
        'conductor.app.asyncSystemTaskExecutors.http.connectTimeout': '10000',
        'JAVA_OPTS': '-Xmx3072m -Xms1024m -Dserver.port=8080'
      },
      portMappings: [{
        containerPort: 8080,
        protocol: ecs.Protocol.TCP,
        hostPort: 8080
      }],

      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'conductor',
        logGroup: new logs.LogGroup(this, 'ConductorLogGroup', {
          logGroupName: `/ecs/conductor-standalone-${environment}`,
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY
        })
      })
    });
// Security group for ECS service
    const ecsSecurityGroup = new ec2.SecurityGroup(this, 'ECSSecurityGroup', {
      vpc,
      description: 'Security group for Conductor ECS service',
      allowAllOutbound: true
    });

    // ECS Service - Run in private subnets
    this.service = new ecs.FargateService(this, 'ConductorService', {
      cluster,
      taskDefinition,
      desiredCount: 1,
      assignPublicIp: false,
      serviceName: `conductor-${environment}`,

      minHealthyPercent: 0,
      maxHealthyPercent: 200,
      securityGroups: [ecsSecurityGroup],
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS
      }
    });

    // Application Load Balancer
    this.loadBalancer = new elbv2.ApplicationLoadBalancer(this, 'ConductorALB', {
      vpc,
      internetFacing: true,
      loadBalancerName: `conductor-alb-${environment}`,
    });

    // Target Group
    const targetGroup = new elbv2.ApplicationTargetGroup(this, 'ConductorTG', {
      vpc,
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      healthCheck: {
        path: '/health',
        healthyHttpCodes: '200,404',
        interval: cdk.Duration.seconds(60),
        timeout: cdk.Duration.seconds(10),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 10
      }
    });

    // Listener
    this.loadBalancer.addListener('ConductorListener', {
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      defaultTargetGroups: [targetGroup]
    });

    // Security group for ALB
    const albSecurityGroup = new ec2.SecurityGroup(this, 'ALBSecurityGroup', {
      vpc,
      description: 'Security group for Conductor ALB',
      allowAllOutbound: true
    });

    albSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(8080),
      'Allow HTTP traffic on port 8080'
    );

    this.loadBalancer.addSecurityGroup(albSecurityGroup);

    ecsSecurityGroup.addIngressRule(
      albSecurityGroup,
      ec2.Port.tcp(8080),
      'Allow traffic from ALB'
    );

    // Attach service to target group
    targetGroup.addTarget(this.service);
  }
}