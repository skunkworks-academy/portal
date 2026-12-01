targetScope = 'subscription'

@description('Azure region for the portal API resources.')
param location string = 'southafricanorth'

@description('Resource group that will contain the portal API resources.')
param resourceGroupName string = 'rg-skunkworks-academy-portal-prod'

@description('Globally unique Function App name.')
param functionAppName string

@description('Globally unique storage account name.')
param storageAccountName string

@description('Microsoft Entra tenant ID used to validate portal API tokens.')
param entraTenantId string = '338a8916-80d9-467c-a94a-7f61d04ef7d5'

@description('Application/client ID used by the SPA and API audience.')
param portalClientId string = 'e22672ae-61a6-434e-b135-3360557819ec'

@description('Application ID URI exposed by the Portal API.')
param applicationIdUri string = 'api://${portalClientId}'

@description('Delegated scope exposed by the Portal API.')
param apiScope string = '${applicationIdUri}/access_as_user'

@description('Allowed browser origins for CORS.')
param allowedOrigins string = 'https://portal.skunkworksacademy.com,https://skunkworks-academy.github.io,http://localhost:5173'

@description('SharePoint tenant hostname used for learner-enrolment records.')
param sharePointHostname string = '202025721807skunkworks.sharepoint.com'

@description('Server-relative SharePoint site path used for learner-enrolment records.')
param sharePointSitePath string = '/sites/InstructorPortal'

@description('Dataverse environment origin for the Jobs workspace.')
@allowed(['https://sw.crm14.dynamics.com'])
param jobsDataverseUrl string = 'https://sw.crm14.dynamics.com'

@description('Verified Microsoft Entra Directory ID for the dedicated Jobs environment; do not copy an application or partner listing ID.')
param jobsDataverseTenantId string = ''

@description('Verified partner Entra directory for provisioned Academy learners; blank disables cross-directory LMS admission.')
param academyPartnerLearnerTenantId string = ''

@description('Publisher prefix of the installed Jobs solution.')
param jobsDataversePrefix string = ''
param jobsDataverseClientId string = ''
@description('Key Vault secret URI for the dedicated Dynamics application.')
param jobsDataverseSecretUri string = ''

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
}

module portalApi './portal-api.bicep' = {
  name: 'portal-api'
  scope: rg
  params: {
    location: location
    functionAppName: functionAppName
    storageAccountName: storageAccountName
    entraTenantId: entraTenantId
    portalClientId: portalClientId
    applicationIdUri: applicationIdUri
    apiScope: apiScope
    allowedOrigins: allowedOrigins
    sharePointHostname: sharePointHostname
    sharePointSitePath: sharePointSitePath
    jobsDataverseUrl: jobsDataverseUrl
    jobsDataverseTenantId: jobsDataverseTenantId
    academyPartnerLearnerTenantId: academyPartnerLearnerTenantId
    jobsDataversePrefix: jobsDataversePrefix
    jobsDataverseClientId: jobsDataverseClientId
    jobsDataverseSecretUri: jobsDataverseSecretUri
  }
}

output functionAppName string = portalApi.outputs.functionAppName
output functionAppHostname string = portalApi.outputs.functionAppHostname
output apiBaseUrl string = 'https://${portalApi.outputs.functionAppHostname}/api'
output resourceGroupName string = resourceGroupName
