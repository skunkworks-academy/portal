@description('Azure region for resources.')
param location string

@description('Globally unique Function App name.')
param functionAppName string

@description('Globally unique storage account name.')
param storageAccountName string

@description('Microsoft Entra tenant ID.')
param entraTenantId string

@description('Application/client ID used for API audience validation.')
param portalClientId string

@description('Application ID URI used by the Portal API.')
param applicationIdUri string = 'api://${portalClientId}'

@description('Delegated scope exposed by the Portal API.')
param apiScope string = '${applicationIdUri}/access_as_user'

@description('Comma-separated allowed browser origins.')
param allowedOrigins string

@description('SharePoint tenant hostname used for learner-enrolment records.')
param sharePointHostname string

@description('Server-relative SharePoint site path used for learner-enrolment records.')
param sharePointSitePath string = '/sites/InstructorPortal'

param jobsDataverseUrl string = 'https://sw.crm14.dynamics.com'
@description('Verified Entra tenant ID for dedicated Jobs Dataverse environment; blank until approved.')
param jobsDataverseTenantId string = ''
param jobsDataversePrefix string = ''
param jobsDataverseClientId string = ''
param jobsDataverseSecretUri string = ''

@description('Existing SCIM settings snapshot; use an empty object only for a new app or unconfigured SCIM.')
@secure()
param preservedScimSettings object

var scimSettingNames = [
  'SCIM_ENABLED'
  'SCIM_PUBLIC_BASE_URL'
  'SCIM_TOKEN_SIGNING_KEY'
  'SCIM_CLIENTS_JSON'
  'SCIM_ENFORCE_PROVISIONED_USERS'
  'SCIM_ENFORCE_AFRICA_LEARNERS'
]
var preservedScimAppSettings = [for setting in filter(items(preservedScimSettings), entry => contains(scimSettingNames, entry.key)): {
  name: setting.key
  value: setting.value
}]

var requestedAllowedOrigins = [for origin in split(allowedOrigins, ','): trim(origin)]
var parsedAllowedOrigins = union(requestedAllowedOrigins, [
  'https://www.skunkworksacademy.com'
  'https://skunkworksacademy.com'
  'https://portal.skunkworksacademy.com'
  'https://publish.skunkworksacademy.com'
  'https://support.skunkworksacademy.com'
  'https://skunkworks-academy.github.io'
])
var effectiveAllowedOrigins = join(parsedAllowedOrigins, ',')
var hostingPlanName = '${functionAppName}-plan'
var appInsightsName = '${functionAppName}-insights'
var workspaceName = '${functionAppName}-logs'
var storageConnectionString = 'DefaultEndpointsProtocol=https;AccountName=${storage.name};EndpointSuffix=${environment().suffixes.storage};AccountKey=${storage.listKeys().keys[0].value}'

// Durable LMS data stays in the API region; no provisioned idle throughput.
resource lmsAccount 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' = {
  name: 'portal-lms-${uniqueString(resourceGroup().id, functionAppName)}'
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    disableLocalAuth: true
    minimalTlsVersion: 'Tls12'
    consistencyPolicy: { defaultConsistencyLevel: 'Session' }
    capabilities: [{ name: 'EnableServerless' }]
    locations: [{ locationName: location, failoverPriority: 0, isZoneRedundant: false }]
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 240
        backupRetentionIntervalInHours: 8
        backupStorageRedundancy: 'Local'
      }
    }
  }
}

resource lmsDatabase 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-05-15' = {
  parent: lmsAccount
  name: 'academy'
  properties: { resource: { id: 'academy' } }
}

resource lmsContainer 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: lmsDatabase
  name: 'lms'
  properties: {
    resource: {
      id: 'lms'
      partitionKey: { paths: ['/organizationId'], kind: 'Hash', version: 2 }
    }
  }
}

resource lmsDataAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: lmsAccount
  name: guid(lmsAccount.id, functionApp.id, 'lms-data-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${lmsAccount.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${lmsAccount.id}/dbs/${lmsDatabase.name}/colls/${lmsContainer.name}'
  }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: workspaceName
  location: location
  properties: {
    retentionInDays: 30
    features: {
      enableLogAccessUsingOnlyResourcePermissions: true
    }
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: appInsightsName
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: workspace.id
  }
}

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: hostingPlanName
  location: location
  kind: 'functionapp'
  sku: {
    name: 'Y1'
    tier: 'Dynamic'
  }
  properties: {
    reserved: true
  }
}

resource functionApp 'Microsoft.Web/sites@2023-12-01' = {
  name: functionAppName
  location: location
  kind: 'functionapp,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    clientAffinityEnabled: false
    siteConfig: {
      linuxFxVersion: 'NODE|22'
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      alwaysOn: false
      cors: {
        allowedOrigins: parsedAllowedOrigins
        supportCredentials: false
      }
      appSettings: concat([
        {
          name: 'JOBS_DATAVERSE_URL'
          value: jobsDataverseUrl
        }
        {
          name: 'JOBS_DATAVERSE_TENANT_ID'
          value: jobsDataverseTenantId
        }
        {
          name: 'JOBS_DATAVERSE_PREFIX'
          value: jobsDataversePrefix
        }
        {
          name: 'JOBS_DATAVERSE_CLIENT_ID'
          value: jobsDataverseClientId
        }
        {
          name: 'JOBS_DATAVERSE_CLIENT_SECRET'
          value: empty(jobsDataverseSecretUri) ? '' : '@Microsoft.KeyVault(SecretUri=${jobsDataverseSecretUri})'
        }
        {
          name: 'JOBS_HOST_TENANT_ID'
          value: tenant().tenantId
        }
        {
          name: 'LMS_COSMOS_ENDPOINT'
          value: lmsAccount.properties.documentEndpoint
        }
        {
          name: 'LMS_COSMOS_DATABASE'
          value: lmsDatabase.name
        }
        {
          name: 'LMS_COSMOS_CONTAINER'
          value: lmsContainer.name
        }
        {
          name: 'LMS_HOME_ORGANIZATION_ID'
          value: 'skunkworks-academy'
        }
        {
          name: 'AzureWebJobsStorage'
          value: storageConnectionString
        }
        {
          name: 'FUNCTIONS_EXTENSION_VERSION'
          value: '~4'
        }
        {
          name: 'FUNCTIONS_WORKER_RUNTIME'
          value: 'node'
        }
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~22'
        }
        {
          name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
          value: appInsights.properties.ConnectionString
        }
        {
          name: 'ENTRA_TENANT_ID'
          value: entraTenantId
        }
        {
          name: 'API_CLIENT_ID'
          value: portalClientId
        }
        {
          name: 'SPA_CLIENT_ID'
          value: portalClientId
        }
        {
          name: 'APPLICATION_ID_URI'
          value: applicationIdUri
        }
        {
          name: 'API_SCOPE'
          value: apiScope
        }
        {
          name: 'GRAPH_TENANT_ID'
          value: entraTenantId
        }
        {
          name: 'SHAREPOINT_HOSTNAME'
          value: sharePointHostname
        }
        {
          name: 'SHAREPOINT_SITE_PATH'
          value: sharePointSitePath
        }
        {
          name: 'ALLOWED_ORIGINS'
          value: effectiveAllowedOrigins
        }
      ], preservedScimAppSettings)
    }
  }
}

output functionAppName string = functionApp.name
output functionAppHostname string = functionApp.properties.defaultHostName
