export const HK64S8X_REGISTER_ADDRESSES = {
  STATUS: 0x0004,
  SCK_PS: 0x0010,
  T0_PS: 0x0011,
  T1_PS: 0x0012,
  T2_PS: 0x0013,
  WDT_PS: 0x0014,
  PGA: 0x0015,
  VR: 0x0016,
  PGA_RVS: 0x0017,
  IW1F: 0x0018,
  IW1E: 0x0019,
  IW2F: 0x001A,
  IW2E: 0x001B,
  TLM0: 0x001C,
  TLM1: 0x001D,
  SPSS: 0x001E,
  WDT_CTR: 0x0020,
  WDT_OVR: 0x0021,
  LVD: 0x0024,
  T0_CTR: 0x0028,
  T0_OVR: 0x0029,
  EN: 0x002C,
  T1PS: 0x002D,
  T012C: 0x002E,
  PA_PPU: 0x0030,
  PA_PPD: 0x0031,
  PA_POD: 0x0032,
  PA_PSL: 0x0033,
  PA_INS: 0x0034,
  PA_POE: 0x0035,
  PA_PCE: 0x0036,
  PA_PCF: 0x0037,
  PA_PIO: 0x0038,
  PA_IOPS: 0x0039,
  PA_IOPE: 0x003A,
  PA_IOS: 0x003B,
  T1BFL: 0x0040,
  T1BFH: 0x0041,
  T1D0L: 0x0042,
  T1D0H: 0x0043,
  T1D1L: 0x0044,
  T1D1H: 0x0045,
  T1D2L: 0x0046,
  T1D2H: 0x0047,
  T1OVL: 0x0048,
  T1OVH: 0x0049,
  T1CTL: 0x004A,
  T1CTH: 0x004B,
  T2BFL: 0x0050,
  T2BFH: 0x0051,
  T2D0L: 0x0052,
  T2D0H: 0x0053,
  T2D1L: 0x0054,
  T2D1H: 0x0055,
  T2D2L: 0x0056,
  T2D2H: 0x0057,
  T2OVL: 0x0058,
  T2OVH: 0x0059,
  T2CTL: 0x005A,
  T2CTH: 0x005B,
  MT: 0x0060,
  DICS: 0x0061,
  CRC: 0x0062,
  LDO: 0x0063,
  CKEY_CNT: 0x0064,
  DA6C0: 0x0065,
  DA6C1: 0x0066,
  DA6C2: 0x0067,
  RTC: 0x0068,
  VLD00: 0x0069,
  VLD01: 0x006A,
  VLD02: 0x006B,
  VLD10: 0x006D,
  VLD11: 0x006E,
  VLD12: 0x006F,
  PB_PPU: 0x0070,
  PB_PPD: 0x0071,
  PB_POD: 0x0072,
  PB_PSL: 0x0073,
  PB_INS: 0x0074,
  PB_POE: 0x0075,
  PB_PCE: 0x0076,
  PB_PCF: 0x0077,
  PB_PIO: 0x0078,
  LVD1: 0x0024,
  PA: 0x0032,
  PA_OD: 0x0032,
  PA_OE: 0x0035,
  PA_PD: 0x0031,
  PA_PU: 0x0030,
  PB: 0x0072,
  PB_OD: 0x0072,
  PB_OE: 0x0075,
  PB_PD: 0x0071,
  PB_PU: 0x0070,
  P0: 0x0032,
  P0_POD: 0x0032,
  P0_POE: 0x0035,
  P0_PIO: 0x0038,
  P0_OD: 0x0032,
  P0_OE: 0x0035,
  P0_PD: 0x0031,
  P0_PU: 0x0030,
  P0_DATA: 0x0038,
  P1: 0x0072,
  P1_POD: 0x0072,
  P1_POE: 0x0075,
  P1_PIO: 0x0078,
  P1_OD: 0x0072,
  P1_OE: 0x0075,
  P1_PD: 0x0071,
  P1_PU: 0x0070,
  P1_DATA: 0x0078
} as const satisfies Record<string, number>;

/** The SDK is versioned with the IDE release so older IDEs cannot overwrite it. */
export const HK64S8X_SDK_VERSION = '0.0.52';

export const HK64S8X_HEADER_CODE = `/* Based on REG825 SFR definitions for HK64S8x/HK8S8110x targets. */
#ifndef HK64S8X_H
#define HK64S8X_H

#define HK64S8X_SDK_VERSION_MAJOR 0
#define HK64S8X_SDK_VERSION_MINOR 0
#define HK64S8X_SDK_VERSION_PATCH 52

/* Fixed-width aliases supported by the HK C frontend. */
typedef unsigned char uint8_t;
typedef char int8_t;
typedef unsigned int uint16_t;
typedef int int16_t;
typedef unsigned char hk_bool;
typedef unsigned char bool;

#define HK_TRUE 1
#define HK_FALSE 0
#define true 1
#define false 0

/* Common single-bit masks for register operations. */
#define HK_BIT0 0x01
#define HK_BIT1 0x02
#define HK_BIT2 0x04
#define HK_BIT3 0x08
#define HK_BIT4 0x10
#define HK_BIT5 0x20
#define HK_BIT6 0x40
#define HK_BIT7 0x80

/* Common register masks and documented Timer 0 defaults. */
#define HK_PORT_ALL_BITS 0xFF
#define HK_PORT_LOW_NIBBLE 0x0F
#define HK_PORT_HIGH_NIBBLE 0xF0
#define IW1F_T0IF 0x01
#define IW1E_T0IE 0x01
#define HK_T0_FLAG_MASK 0x01
#define HK_T0_INTERRUPT_ENABLE_MASK 0x01
#define HK_T0_PRESCALER_128 0x1F
#define HK_T0_OVERFLOW_DEFAULT 0xFF
#define HK_T0_ISR_VECTOR 1

#define __SFR(addr) (*(volatile unsigned char *)(addr))

/* Special function registers */
#define STATUS                   __SFR(0x04)
#define SCK_PS                   __SFR(0x10)
#define T0_PS                    __SFR(0x11)
#define T1_PS                    __SFR(0x12)
#define T2_PS                    __SFR(0x13)
#define WDT_PS                   __SFR(0x14)
#define PGA                      __SFR(0x15)
#define VR                       __SFR(0x16)
#define PGA_RVS                  __SFR(0x17)
#define IW1F                     __SFR(0x18)
#define IW1E                     __SFR(0x19)
#define IW2F                     __SFR(0x1A)
#define IW2E                     __SFR(0x1B)
#define TLM0                     __SFR(0x1C)
#define TLM1                     __SFR(0x1D)
#define SPSS                     __SFR(0x1E)
#define WDT_CTR                  __SFR(0x20)
#define WDT_OVR                  __SFR(0x21)
#define LVD                      __SFR(0x24)
#define T0_CTR                   __SFR(0x28)
#define T0_OVR                   __SFR(0x29)
#define EN                       __SFR(0x2C)
#define T1PS                     __SFR(0x2D)
#define T012C                    __SFR(0x2E)
#define PA_PPU                   __SFR(0x30)
#define PA_PPD                   __SFR(0x31)
#define PA_POD                   __SFR(0x32)
#define PA_PSL                   __SFR(0x33)
#define PA_INS                   __SFR(0x34)
#define PA_POE                   __SFR(0x35)
#define PA_PCE                   __SFR(0x36)
#define PA_PCF                   __SFR(0x37)
#define PA_PIO                   __SFR(0x38)
#define PA_IOPS                  __SFR(0x39)
#define PA_IOPE                  __SFR(0x3A)
#define PA_IOS                   __SFR(0x3B)
#define T1BFL                    __SFR(0x40)
#define T1BFH                    __SFR(0x41)
#define T1D0L                    __SFR(0x42)
#define T1D0H                    __SFR(0x43)
#define T1D1L                    __SFR(0x44)
#define T1D1H                    __SFR(0x45)
#define T1D2L                    __SFR(0x46)
#define T1D2H                    __SFR(0x47)
#define T1OVL                    __SFR(0x48)
#define T1OVH                    __SFR(0x49)
#define T1CTL                    __SFR(0x4A)
#define T1CTH                    __SFR(0x4B)
#define T2BFL                    __SFR(0x50)
#define T2BFH                    __SFR(0x51)
#define T2D0L                    __SFR(0x52)
#define T2D0H                    __SFR(0x53)
#define T2D1L                    __SFR(0x54)
#define T2D1H                    __SFR(0x55)
#define T2D2L                    __SFR(0x56)
#define T2D2H                    __SFR(0x57)
#define T2OVL                    __SFR(0x58)
#define T2OVH                    __SFR(0x59)
#define T2CTL                    __SFR(0x5A)
#define T2CTH                    __SFR(0x5B)
#define MT                       __SFR(0x60)
#define DICS                     __SFR(0x61)
#define CRC                      __SFR(0x62)
#define LDO                      __SFR(0x63)
#define CKEY_CNT                 __SFR(0x64)
#define DA6C0                    __SFR(0x65)
#define DA6C1                    __SFR(0x66)
#define DA6C2                    __SFR(0x67)
#define RTC                      __SFR(0x68)
#define VLD00                    __SFR(0x69)
#define VLD01                    __SFR(0x6A)
#define VLD02                    __SFR(0x6B)
#define VLD10                    __SFR(0x6D)
#define VLD11                    __SFR(0x6E)
#define VLD12                    __SFR(0x6F)
#define PB_PPU                   __SFR(0x70)
#define PB_PPD                   __SFR(0x71)
#define PB_POD                   __SFR(0x72)
#define PB_PSL                   __SFR(0x73)
#define PB_INS                   __SFR(0x74)
#define PB_POE                   __SFR(0x75)
#define PB_PCE                   __SFR(0x76)
#define PB_PCF                   __SFR(0x77)
#define PB_PIO                   __SFR(0x78)

/* T0 polling helpers. T0_PS=0x1F enables T0 with a /128 prescaler.
 * delay_200ms() is approximately 200 ms when SCK is 2 MHz. */
static void t0_init(void)
{
    T0_PS = HK_T0_PRESCALER_128;
    T0_OVR = HK_T0_OVERFLOW_DEFAULT;
    IW1F = IW1F & 0xFE;
}

static void hk_t0_clear_flag(void)
{
    IW1F = IW1F & 0xFE;
}

static void hk_t0_wait_overflow(void)
{
    unsigned char overflow;

    overflow = IW1F & HK_T0_FLAG_MASK;
    while (overflow == 0) {
        overflow = IW1F & HK_T0_FLAG_MASK;
        ;
    }
    hk_t0_clear_flag();
}

static void delay_200ms(void)
{
    unsigned char count;
    unsigned char overflow;

    count = 12;
    while (count != 0) {
        overflow = IW1F & 0x01;
        while (overflow == 0) {
            overflow = IW1F & 0x01;
            ;
        }

        IW1F = IW1F & 0xFE;
        count--;
    }
}

/* Simple GPIO helpers. They write the existing SFRs and do not allocate state. */
static void hk_gpio_a_output(unsigned char mask)
{
    PA_POE = mask;
}

static void hk_gpio_a_write(unsigned char value)
{
    PA_PIO = value;
}

static void hk_gpio_b_output(unsigned char mask)
{
    PB_POE = mask;
}

static void hk_gpio_b_write(unsigned char value)
{
    PB_PIO = value;
}

/* Compatibility aliases */
#define LVD1                     LVD
#define PA                       PA_POD
#define PA_OD                    PA_POD
#define PA_OE                    PA_POE
#define PA_PD                    PA_PPD
#define PA_PU                    PA_PPU
#define PB                       PB_POD
#define PB_OD                    PB_POD
#define PB_OE                    PB_POE
#define PB_PD                    PB_PPD
#define PB_PU                    PB_PPU
#define P0                       PA_POD
#define P0_POD                   PA_POD
#define P0_POE                   PA_POE
#define P0_PIO                   PA_PIO
#define P0_OD                    PA_POD
#define P0_OE                    PA_POE
#define P0_PD                    PA_PPD
#define P0_PU                    PA_PPU
#define P0_DATA                  PA_PIO
#define P1                       PB_POD
#define P1_POD                   PB_POD
#define P1_POE                   PB_POE
#define P1_PIO                   PB_PIO
#define P1_OD                    PB_POD
#define P1_OE                    PB_POE
#define P1_PD                    PB_PPD
#define P1_PU                    PB_PPU
#define P1_DATA                  PB_PIO

/* OPTION registers (byte offsets in 32-byte option area) */
#define OPT_LVR                  (0x00)
#define OPT_OSC16M               (0x01)
#define OPT_OSC8M                (0x02)
#define OPT_LP                   (0x03)
#define OPT_FEN                  (0x04)
#define OPT_MAS                  (0x05)
#define OPT_MAE                  (0x06)
#define OPT_MAT                  (0x07)
#define OPT_IR1SEL               (0x08)
#define OPT_IR2SEL               (0x09)
#define OPT_OSC128K              (0x0A)
#define HK_OPTION_SIZE_BYTES     32

/* Memory layout */
#define HK_ROM_BASE              0x0000
#define HK_ROM_SIZE_WORDS        1024
#define HK_RAM_BASE              0x0080
#define HK_RAM_SIZE_BYTES        64
#define HK_RESET_VECTOR          0x0000
#define HK_INTERRUPT_VECTOR      0x0008

#endif /* HK64S8X_H */
`;

/**
 * The register map is currently shared by the HK64S8x compiler backend. The
 * target macro makes the selected profile explicit to C sources and lets the
 * build fingerprint distinguish otherwise identical built-in headers.
 */
export function createHk64s8xTargetHeaderCode(targetMcu: string): string {
  const targetMacro = targetMcu.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  return `/* IDE target profile: ${targetMcu}. Verify peripheral differences against the production datasheet. */
#define HK64S8X_TARGET_${targetMacro} 1

${HK64S8X_HEADER_CODE}`;
}
