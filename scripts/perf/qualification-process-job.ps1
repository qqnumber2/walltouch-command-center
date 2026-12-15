$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if (-not ("WallTouch.QualificationProcessJob" -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace WallTouch
{
    public sealed class QualificationProcessJob : IDisposable
    {
        private const uint CreateSuspended = 0x00000004;
        private const uint CreateUnicodeEnvironment = 0x00000400;
        private const uint JobObjectLimitKillOnJobClose = 0x00002000;
        private const int JobObjectBasicAccountingInformation = 1;
        private const int JobObjectExtendedLimitInformation = 9;
        private IntPtr job;
        private bool stopped;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct StartupInfo
        {
            public int cb; public string reserved; public string desktop; public string title;
            public int x; public int y; public int xSize; public int ySize; public int xCountChars; public int yCountChars;
            public int fillAttribute; public int flags; public short showWindow; public short reserved2; public IntPtr reservedPointer;
            public IntPtr standardInput; public IntPtr standardOutput; public IntPtr standardError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ProcessInformation
        {
            public IntPtr process; public IntPtr thread; public int processId; public int threadId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IoCounters
        {
            public ulong readOperationCount; public ulong writeOperationCount; public ulong otherOperationCount;
            public ulong readTransferCount; public ulong writeTransferCount; public ulong otherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BasicLimitInformation
        {
            public long perProcessUserTimeLimit; public long perJobUserTimeLimit; public uint limitFlags;
            public UIntPtr minimumWorkingSetSize; public UIntPtr maximumWorkingSetSize;
            public uint activeProcessLimit; public UIntPtr affinity; public uint priorityClass; public uint schedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ExtendedLimitInformation
        {
            public BasicLimitInformation basicLimitInformation; public IoCounters ioInfo;
            public UIntPtr processMemoryLimit; public UIntPtr jobMemoryLimit; public UIntPtr peakProcessMemoryUsed; public UIntPtr peakJobMemoryUsed;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BasicAccountingInformation
        {
            public long totalUserTime; public long totalKernelTime; public long thisPeriodTotalUserTime; public long thisPeriodTotalKernelTime;
            public uint totalPageFaultCount; public uint totalProcesses; public uint activeProcesses; public uint totalTerminatedProcesses;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(IntPtr job, int informationClass, ref ExtendedLimitInformation information, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool QueryInformationJobObject(IntPtr job, int informationClass, out BasicAccountingInformation information, uint length, IntPtr returnLength);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateJobObject(IntPtr job, uint exitCode);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateProcess(IntPtr process, uint exitCode);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CreateProcess(
            string applicationName, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
            bool inheritHandles, uint creationFlags, IntPtr environment, string currentDirectory,
            ref StartupInfo startupInfo, out ProcessInformation processInformation);

        public QualificationProcessJob()
        {
            job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateJobObject failed.");
            ExtendedLimitInformation limits = new ExtendedLimitInformation();
            limits.basicLimitInformation.limitFlags = JobObjectLimitKillOnJobClose;
            if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation))))
            {
                int error = Marshal.GetLastWin32Error();
                CloseHandle(job); job = IntPtr.Zero;
                throw new Win32Exception(error, "SetInformationJobObject failed.");
            }
        }

        public Process Start(string fileName, string arguments, string workingDirectory, IDictionary overrides)
        {
            EnsureOpen();
            if (String.IsNullOrWhiteSpace(fileName)) throw new ArgumentException("A qualification executable is required.");
            SortedDictionary<string, string> environment = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (DictionaryEntry entry in Environment.GetEnvironmentVariables()) environment[(string)entry.Key] = (string)entry.Value;
            if (overrides != null)
            {
                foreach (DictionaryEntry entry in overrides) environment[(string)entry.Key] = Convert.ToString(entry.Value);
            }
            StringBuilder environmentBlock = new StringBuilder();
            foreach (KeyValuePair<string, string> entry in environment) environmentBlock.Append(entry.Key).Append('=').Append(entry.Value).Append('\0');
            environmentBlock.Append('\0');
            IntPtr environmentPointer = Marshal.StringToHGlobalUni(environmentBlock.ToString());
            ProcessInformation processInformation = new ProcessInformation();
            StartupInfo startupInfo = new StartupInfo(); startupInfo.cb = Marshal.SizeOf(typeof(StartupInfo));
            StringBuilder commandLine = new StringBuilder("\"" + fileName + "\"" + (String.IsNullOrWhiteSpace(arguments) ? "" : " " + arguments));
            try
            {
                if (!CreateProcess(fileName, commandLine, IntPtr.Zero, IntPtr.Zero, false, CreateSuspended | CreateUnicodeEnvironment,
                    environmentPointer, workingDirectory, ref startupInfo, out processInformation))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateProcess failed.");
                if (!AssignProcessToJobObject(job, processInformation.process))
                {
                    int error = Marshal.GetLastWin32Error();
                    TerminateProcess(processInformation.process, 1);
                    throw new Win32Exception(error, "AssignProcessToJobObject failed before the qualification process resumed.");
                }
                if (ResumeThread(processInformation.thread) == UInt32.MaxValue)
                {
                    int error = Marshal.GetLastWin32Error();
                    TerminateJobObject(job, 1);
                    throw new Win32Exception(error, "ResumeThread failed for the contained qualification process.");
                }
                return Process.GetProcessById(processInformation.processId);
            }
            finally
            {
                if (processInformation.thread != IntPtr.Zero) CloseHandle(processInformation.thread);
                if (processInformation.process != IntPtr.Zero) CloseHandle(processInformation.process);
                Marshal.FreeHGlobal(environmentPointer);
                for (int index = 0; index < environmentBlock.Length; index++) environmentBlock[index] = '\0';
                environment.Clear();
            }
        }

        public int ActiveProcessCount
        {
            get
            {
                EnsureOpen();
                BasicAccountingInformation accounting;
                if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, out accounting,
                    (uint)Marshal.SizeOf(typeof(BasicAccountingInformation)), IntPtr.Zero))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "QueryInformationJobObject failed.");
                return checked((int)accounting.activeProcesses);
            }
        }

        public void StopAndVerify(int timeoutMilliseconds)
        {
            EnsureOpen();
            if (timeoutMilliseconds < 1 || timeoutMilliseconds > 60000) throw new ArgumentOutOfRangeException("timeoutMilliseconds");
            if (!TerminateJobObject(job, 1)) throw new Win32Exception(Marshal.GetLastWin32Error(), "TerminateJobObject failed.");
            Stopwatch timeout = Stopwatch.StartNew();
            while (ActiveProcessCount != 0)
            {
                if (timeout.ElapsedMilliseconds >= timeoutMilliseconds) throw new TimeoutException("The exact qualification process job did not become empty.");
                Thread.Sleep(20);
            }
            stopped = true;
            CloseJob();
        }

        public void Dispose()
        {
            if (job == IntPtr.Zero) return;
            if (!stopped) TerminateJobObject(job, 1);
            CloseJob();
        }

        private void CloseJob()
        {
            IntPtr current = job; job = IntPtr.Zero;
            if (current != IntPtr.Zero && !CloseHandle(current)) throw new Win32Exception(Marshal.GetLastWin32Error(), "CloseHandle failed for the qualification job.");
        }

        private void EnsureOpen()
        {
            if (job == IntPtr.Zero) throw new ObjectDisposedException("QualificationProcessJob");
        }
    }
}
'@
}

function New-WallTouchQualificationProcessJob {
  return [WallTouch.QualificationProcessJob]::new()
}

function Start-WallTouchQualificationJobProcess {
  param(
    [Parameter(Mandatory = $true)][WallTouch.QualificationProcessJob]$Job,
    [Parameter(Mandatory = $true)][string]$FileName,
    [string]$Arguments,
    [Parameter(Mandatory = $true)][string]$WorkingDirectory,
    [hashtable]$Environment = @{}
  )
  $executable = if ([IO.Path]::IsPathRooted($FileName)) { [IO.Path]::GetFullPath($FileName) } else { (Get-Command $FileName -ErrorAction Stop | Select-Object -First 1).Source }
  return $Job.Start($executable, $Arguments, $WorkingDirectory, $Environment)
}

function Get-WallTouchQualificationJobProcessCount {
  param([Parameter(Mandatory = $true)][WallTouch.QualificationProcessJob]$Job)
  return $Job.ActiveProcessCount
}

function Stop-WallTouchQualificationProcessJob {
  param(
    [Parameter(Mandatory = $true)][WallTouch.QualificationProcessJob]$Job,
    [ValidateRange(1, 60000)][int]$TimeoutMs = 5000
  )
  $Job.StopAndVerify($TimeoutMs)
}
