# Security policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately to [Vaibhav Pandey](mailto:contact@vaibhavpandey.com) with “creditcrypt security” in the subject. Keep sensitive details out of public issues and pull requests.

Include the package and Node.js versions, operating system, affected backend, expected behavior, impact and a minimal reproduction using synthetic credentials. Remove secrets, private identifiers, logs containing authorization headers and cloud configuration files.

## Scope

Report unexpected disclosure, cross-namespace access, incorrect handling of backend failures or problems with published packages. Include the affected release and whether you reproduced the issue on the latest version.

The library sends string values to the backend selected by the application. Resource names contain readable identifiers. A namespace groups entries and does not replace vault permissions. Listing inspects credential metadata and returns service and account names. An unscoped store can match credentials created by other applications. Choose a distinct namespace and avoid bulk operations on unfamiliar entries.
