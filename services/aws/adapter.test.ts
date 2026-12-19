import { expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { run } from "../../adapters/test/run.ts";

// Signature Version 4 of a GET with no body, written here from AWS's description of it rather
// than taken from the adapter, and held to AWS's own test suite before the adapter is held to it.
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const mac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
function signature(secret: string, region: string, service: string, stamp: string, host: string, query: string): string {
  const strict = (text: string) => encodeURIComponent(decodeURIComponent(text)).replace(/[!'()*]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`);
  const pairs = query.split("&").filter(Boolean).map((pair) => pair.split("=").map(strict) as [string, string]);
  const canonical = pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((pair) => pair.join("=")).join("&");
  const request = `GET\n/\n${canonical}\nhost:${host}\nx-amz-date:${stamp}\n\nhost;x-amz-date\n${sha("")}`;
  const day = stamp.slice(0, 8);
  const key = [region, service, "aws4_request"].reduce((held, part) => mac(held, part), mac(`AWS4${secret}`, day));
  return mac(key, `AWS4-HMAC-SHA256\n${stamp}\n${day}/${region}/${service}/aws4_request\n${sha(request)}`).toString("hex");
}

// The credentials and signatures of get-vanilla and get-vanilla-query-order-key-case in AWS's
// Signature Version 4 test suite, as published at
// https://github.com/awslabs/aws-c-auth/tree/main/tests/aws-signing-test-suite/v4
const environment = { AWS_ACCESS_KEY_ID: "AKIDEXAMPLE", AWS_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };

test("the signature this test holds the adapter to is the one AWS publishes", () => {
  const suite = (query: string) => signature(environment.AWS_SECRET_ACCESS_KEY, "us-east-1", "service", "20150830T123600Z", "example.amazonaws.com", query);
  expect(suite("")).toBe("5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31");
  expect(suite("Param2=value2&Param1=value1")).toBe("b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500");
});

// The first reservation is the sample response of
// https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_DescribeInstances.html as published.
// The second is written here from the same elements, to have what the sample lacks: an instance
// with no tags, one whose Name is not its first tag and holds escaped characters, and the
// `nextToken` the page documents, with the value of its own sample request.
const sample = `<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">
    <requestId>8f7724cf-496f-496e-8fe3-example</requestId>
    <reservationSet>
        <item>
            <reservationId>r-1234567890abcdef0</reservationId>
            <ownerId>123456789012</ownerId>
            <groupSet/>
            <instancesSet>
                <item>
                    <instanceId>i-1234567890abcdef0</instanceId>
                    <imageId>ami-bff32ccc</imageId>
                    <instanceState>
                        <code>16</code>
                        <name>running</name>
                    </instanceState>
                    <privateDnsName>ip-192-168-1-88.eu-west-1.compute.internal</privateDnsName>
                    <dnsName>ec2-54-194-252-215.eu-west-1.compute.amazonaws.com</dnsName>
                    <reason/>
                    <keyName>my_keypair</keyName>
                    <amiLaunchIndex>0</amiLaunchIndex>
                    <productCodes/>
                    <instanceType>t2.micro</instanceType>
                    <launchTime>2018-05-08T16:46:19.000Z</launchTime>
                    <placement>
                        <availabilityZone>eu-west-1c</availabilityZone>
                        <groupName/>
                        <tenancy>default</tenancy>
                    </placement>
                    <monitoring>
                        <state>disabled</state>
                    </monitoring>
                    <subnetId>subnet-56f5f633</subnetId>
                    <vpcId>vpc-11112222</vpcId>
                    <privateIpAddress>192.168.1.88</privateIpAddress>
                    <ipAddress>54.194.252.215</ipAddress>
                    <sourceDestCheck>true</sourceDestCheck>
                    <groupSet>
                        <item>
                            <groupId>sg-e4076980</groupId>
                            <groupName>SecurityGroup1</groupName>
                        </item>
                    </groupSet>
                    <architecture>x86_64</architecture>
                    <rootDeviceType>ebs</rootDeviceType>
                    <rootDeviceName>/dev/xvda</rootDeviceName>
                    <blockDeviceMapping>
                        <item>
                            <deviceName>/dev/xvda</deviceName>
                            <ebs>
                                <volumeId>vol-1234567890abcdef0</volumeId>
                                <status>attached</status>
                                <attachTime>2015-12-22T10:44:09.000Z</attachTime>
                                <deleteOnTermination>true</deleteOnTermination>
                            </ebs>
                        </item>
                    </blockDeviceMapping>
                    <virtualizationType>hvm</virtualizationType>
                    <clientToken>xMcwG14507example</clientToken>
                    <tagSet>
                        <item>
                            <key>Name</key>
                            <value>Server_1</value>
                        </item>
                    </tagSet>
                    <hypervisor>xen</hypervisor>
                    <networkInterfaceSet>
                        <item>
                            <networkInterfaceId>eni-551ba033</networkInterfaceId>
                            <subnetId>subnet-56f5f633</subnetId>
                            <vpcId>vpc-11112222</vpcId>
                            <description>Primary network interface</description>
                            <ownerId>123456789012</ownerId>
                            <status>in-use</status>
                            <macAddress>02:dd:2c:5e:01:69</macAddress>
                            <privateIpAddress>192.168.1.88</privateIpAddress>
                            <privateDnsName>ip-192-168-1-88.eu-west-1.compute.internal</privateDnsName>
                            <sourceDestCheck>true</sourceDestCheck>
                            <groupSet>
                                <item>
                                    <groupId>sg-e4076980</groupId>
                                    <groupName>SecurityGroup1</groupName>
                                </item>
                            </groupSet>
                            <attachment>
                                <attachmentId>eni-attach-39697adc</attachmentId>
                                <deviceIndex>0</deviceIndex>
                                <status>attached</status>
                                <attachTime>2018-05-08T16:46:19.000Z</attachTime>
                                <deleteOnTermination>true</deleteOnTermination>
                            </attachment>
                            <association>
                                <publicIp>54.194.252.215</publicIp>
                                <publicDnsName>ec2-54-194-252-215.eu-west-1.compute.amazonaws.com</publicDnsName>
                                <ipOwnerId>amazon</ipOwnerId>
                            </association>
                            <privateIpAddressesSet>
                                <item>
                                    <privateIpAddress>192.168.1.88</privateIpAddress>
                                    <privateDnsName>ip-192-168-1-88.eu-west-1.compute.internal</privateDnsName>
                                    <primary>true</primary>
                                    <association>
                                    <publicIp>54.194.252.215</publicIp>
                                    <publicDnsName>ec2-54-194-252-215.eu-west-1.compute.amazonaws.com</publicDnsName>
                                    <ipOwnerId>amazon</ipOwnerId>
                                    </association>
                                </item>
                            </privateIpAddressesSet>
                            <ipv6AddressesSet>
                               <item>
                                   <ipv6Address>2001:db8:1234:1a2b::123</ipv6Address>
                               </item>
                           </ipv6AddressesSet>
                        </item>
                    </networkInterfaceSet>
                    <iamInstanceProfile>
                        <arn>arn:aws:iam::123456789012:instance-profile/AdminRole</arn>
                        <id>ABCAJEDNCAA64SSD123AB</id>
                    </iamInstanceProfile>
                    <ebsOptimized>false</ebsOptimized>
                    <cpuOptions>
                        <coreCount>1</coreCount>
                        <threadsPerCore>1</threadsPerCore>
                    </cpuOptions>
                </item>
            </instancesSet>
        </item>
        <item>
            <reservationId>r-0fedcba9876543210</reservationId>
            <ownerId>123456789012</ownerId>
            <groupSet/>
            <instancesSet>
                <item>
                    <instanceId>i-0fedcba9876543210</instanceId>
                    <imageId>ami-bff32ccc</imageId>
                    <instanceState>
                        <code>80</code>
                        <name>stopped</name>
                    </instanceState>
                    <privateDnsName>ip-192-168-1-89.eu-west-1.compute.internal</privateDnsName>
                    <dnsName/>
                    <instanceType>t2.small</instanceType>
                    <launchTime>2018-05-09T09:00:00.000Z</launchTime>
                    <placement>
                        <availabilityZone>eu-west-1a</availabilityZone>
                        <groupName/>
                        <tenancy>default</tenancy>
                    </placement>
                    <privateIpAddress>192.168.1.89</privateIpAddress>
                    <networkInterfaceSet>
                        <item>
                            <networkInterfaceId>eni-551ba034</networkInterfaceId>
                            <privateIpAddress>192.168.1.89</privateIpAddress>
                        </item>
                    </networkInterfaceSet>
                </item>
                <item>
                    <instanceId>i-0aaaabbbbccccdddd</instanceId>
                    <instanceState>
                        <code>0</code>
                        <name>pending</name>
                    </instanceState>
                    <instanceType>t2.micro</instanceType>
                    <launchTime>2018-05-09T09:00:01.000Z</launchTime>
                    <placement>
                        <availabilityZone>eu-west-1a</availabilityZone>
                    </placement>
                    <tagSet>
                        <item>
                            <key>Owner</key>
                            <value>DbAdmin</value>
                        </item>
                        <item>
                            <key>Name</key>
                            <value>R&amp;D &lt;batch&gt; &#35;2</value>
                        </item>
                    </tagSet>
                </item>
            </instancesSet>
        </item>
    </reservationSet>
    <nextToken>eyJOZXh0VG9rZW4iOiBudWxsLCAiYm90b190cnVuY2F0ZV9hbW91bnQiEXAMPLE=</nextToken>
</DescribeInstancesResponse>`;

test("instances of a region are asked for with a signed request, and read out of both reservations", async () => {
  const began = Date.now();
  const listed = await run("aws", {
    operation: "rows.list", view: "instances", parameters: { region: "eu-west-1" },
    next: "eyJOZXh0VG9rZW4iOiBudWxsLCAiYm90b190cnVuY2F0ZV9hbW91bnQiEXAMPLE=",
  }, environment, () => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${sample}`, { headers: { "Content-Type": "text/xml;charset=UTF-8" } }));
  const asked = listed.asked[0]!;
  expect(listed.asked.length).toBe(1);
  expect(asked.method).toBe("GET");
  expect(asked.url.href).toBe("https://ec2.eu-west-1.amazonaws.com/?Action=DescribeInstances&MaxResults=100&NextToken=eyJOZXh0VG9rZW4iOiBudWxsLCAiYm90b190cnVuY2F0ZV9hbW91bnQiEXAMPLE%3D&Version=2016-11-15");
  const stamp = asked.headers.get("x-amz-date") ?? "";
  expect(stamp).toMatch(/^\d{8}T\d{6}Z$/);
  const at = Date.parse(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
  expect(at).toBeGreaterThanOrEqual(began - 1000);
  expect(at).toBeLessThanOrEqual(Date.now());
  expect(asked.headers.get("authorization")).toBe(
    `AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/${stamp.slice(0, 8)}/eu-west-1/ec2/aws4_request, SignedHeaders=host;x-amz-date, Signature=${
      signature(environment.AWS_SECRET_ACCESS_KEY, "eu-west-1", "ec2", stamp, asked.url.host, asked.url.search.slice(1))}`,
  );
  expect(listed.result.rows).toEqual([
    { id: "i-1234567890abcdef0", title: "Server_1", link: null, values: { state: "running", type: "t2.micro", zone: "eu-west-1c", address: "54.194.252.215", private: "192.168.1.88", launched: "2018-05-08T16:46:19Z" } },
    { id: "i-0fedcba9876543210", title: "i-0fedcba9876543210", link: null, values: { state: "stopped", type: "t2.small", zone: "eu-west-1a", address: null, private: "192.168.1.89", launched: "2018-05-09T09:00:00Z" } },
    { id: "i-0aaaabbbbccccdddd", title: "R&D <batch> #2", link: null, values: { state: "pending", type: "t2.micro", zone: "eu-west-1a", address: null, private: null, launched: "2018-05-09T09:00:01Z" } },
  ]);
  expect(listed.result.next).toBe("eyJOZXh0VG9rZW4iOiBudWxsLCAiYm90b190cnVuY2F0ZV9hbW91bnQiEXAMPLE=");
});

test("a region that is not one, or an answer that is not EC2's, shows nothing rather than part of it", async () => {
  const request = { operation: "rows.list", view: "instances", next: null };
  const refused = await run("aws", { ...request, parameters: { region: "eu-west-1.evil.example/" } }, environment, () => ({}));
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
  const cut = await run("aws", { ...request, parameters: { region: "eu-west-1" } }, environment,
    () => new Response(sample.slice(0, sample.indexOf("</instancesSet>"))));
  expect(cut.result).toEqual({ operation: "error", code: "invalid_response" });
});

// EC2 answers a refused request as its reference writes one, a code and a message:
// https://docs.aws.amazon.com/AWSEC2/latest/APIReference/errors-overview.html
// The codes and what is said of each are those of its common client errors there, but for
// SignatureDoesNotMatch, which AWS gives a key it knows whose secret is wrong, with the same
// 403 as a read the key may not make.
const refusal = (status: number, code: string, message: string) => () => new Response(
  `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Errors>
         <Error>
           <Code>${code}</Code>
           <Message>${message}</Message>
         </Error>
    </Errors>
    <RequestID>ea966190-f9aa-478e-9ede-example</RequestID>
</Response>`, { status, headers: { "Content-Type": "text/xml;charset=UTF-8" } });

test("a refusal is of the credentials unless EC2 says it knows them and refused the read", async () => {
  const answered = async (provider: () => Response) =>
    (await run("aws", { operation: "rows.list", view: "instances", parameters: { region: "eu-west-1" }, next: null }, environment, provider)).result;
  for (const [status, code, message] of [
    [401, "AuthFailure", "The provided credentials could not be validated."],
    [403, "SignatureDoesNotMatch", "The request signature we calculated does not match the signature you provided."],
    [403, "InvalidClientTokenId", "The X.509 certificate or credentials provided do not exist in our records."],
    [403, "IncompleteSignature", "The request signature does not conform to AWS standards."],
    [403, "MissingAuthenticationToken", "The request must contain valid credentials."],
    [403, "Blocked", "Your account is currently blocked."],
  ] as const) {
    expect(await answered(refusal(status, code, message))).toEqual({ operation: "error", code: "unauthorized" });
  }
  expect(await answered(refusal(403, "UnauthorizedOperation", "You are not authorized to perform this operation.")))
    .toEqual({ operation: "error", code: "denied" });
  // Nothing EC2 wrote, so nothing says the credentials are known.
  expect(await answered(() => new Response(null, { status: 403 }))).toEqual({ operation: "error", code: "unauthorized" });
});

// The sample responses of
// https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html and
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_ListAccountAliases.html as published.
const identity = `<GetCallerIdentityResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/">
  <GetCallerIdentityResult>
  <Arn>arn:aws:iam::123456789012:user/Alice</Arn>
  <UserId>AIDACKCEVSQ6C2EXAMPLE</UserId>
  <Account>123456789012</Account>
  </GetCallerIdentityResult>
  <ResponseMetadata>
    <RequestId>01234567-89ab-cdef-0123-456789abcdef</RequestId>
  </ResponseMetadata>
</GetCallerIdentityResponse>`;
const aliases = `<ListAccountAliasesResponse xmlns="https://iam.amazonaws.com/doc/2010-05-08/">
<ListAccountAliasesResult>
  <IsTruncated>false</IsTruncated>
  <AccountAliases>
    <member>example-corporation</member>
  </AccountAliases>
</ListAccountAliasesResult>
<ResponseMetadata>
  <RequestId>c5a076e9-f1b0-11df-8fbe-45274EXAMPLE</RequestId>
</ResponseMetadata>
</ListAccountAliasesResponse>`;

test("an account is told by its number, and by its alias where the key may ask for one", async () => {
  const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
  const told = await run("aws", request, environment, ({ url }) => new Response(url.host === "sts.amazonaws.com" ? identity : aliases));
  expect(told.asked.map((one) => one.url.href)).toEqual([
    "https://sts.amazonaws.com/?Action=GetCallerIdentity&Version=2011-06-15",
    "https://iam.amazonaws.com/?Action=ListAccountAliases&Version=2010-05-08",
  ]);
  for (const [at, service] of ["sts", "iam"].entries()) {
    const asked = told.asked[at]!;
    const stamp = asked.headers.get("x-amz-date") ?? "";
    expect(asked.headers.get("authorization")).toBe(
      `AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/${stamp.slice(0, 8)}/us-east-1/${service}/aws4_request, SignedHeaders=host;x-amz-date, Signature=${
        signature(environment.AWS_SECRET_ACCESS_KEY, "us-east-1", service, stamp, asked.url.host, asked.url.search.slice(1))}`,
    );
  }
  expect(told.result.rows).toEqual([{ id: "123456789012", title: "Account example-corporation (123456789012)", link: null, values: {} }]);

  const unnamed = await run("aws", request, environment, ({ url }) =>
    url.host === "sts.amazonaws.com" ? new Response(identity) : new Response("<ErrorResponse/>", { status: 403 }));
  expect(unnamed.result.rows).toEqual([{ id: "123456789012", title: "Account 123456789012", link: null, values: {} }]);
});
